import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { build } from 'esbuild';

const shop = 'example.myshopify.com';
const gid = 'gid://shopify/Customer/123';
const pending = { id: 'pending-1', customerId: null, status: 'pending', approvalState: 'pending' };
const bundled = await build({
  entryPoints: ['app/lib/customer-registration-lookup.server.ts'],
  bundle: true, write: false, platform: 'node', format: 'cjs',
  plugins: [{ name: 'test-deps', setup(b) {
    b.onResolve({filter: /(?:db|offline-admin)\.server$/}, args => ({path: args.path, namespace: 'mock'}));
    b.onLoad({filter: /.*/, namespace: 'mock'}, args => ({contents: args.path.includes('db.server')
      ? 'export default globalThis.db;'
      : 'export const getOfflineAdminForShop = globalThis.offline;'}));
  }}],
});

function fixture({linked = null, rows = [], customer = {id: gid, defaultEmailAddress: {emailAddress: 'owner@example.test'}}, errors, http = 200, dbError = false} = {}) {
  const calls = [];
  const db = {registration: {
    async findFirst(query) { calls.push(query); if (dbError) throw new Error('db down'); return linked; },
    async findMany(query) { calls.push(query); return rows; },
  }};
  const admin = {async graphql(query, options) { calls.push(options); return new Response(JSON.stringify({data: {customer}, errors}), {status: http}); }};
  const context = {module: {exports: {}}, db, offline: async name => { assert.equal(name, shop); return {admin}; }};
  vm.runInNewContext(bundled.outputFiles[0].text, context);
  return {calls, resolve: (id = '123', client = admin) => context.module.exports.resolveCustomerRegistration(shop, id, client)};
}

test('linked registration accepts numeric and GID identity in the verified shop', async () => {
  for (const id of ['123', gid]) {
    const f = fixture({linked: {...pending, customerId: gid}});
    assert.equal((await f.resolve(id)).id, pending.id);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].where.shop, shop);
    assert.equal(JSON.stringify(f.calls[0].where.customerId.in), JSON.stringify([gid, '123']));
  }
});

test('unlinked pending registration is found using only Shopify-returned email and tenant scope', async () => {
  const f = fixture({rows: [pending]});
  assert.equal((await f.resolve('123', null)).status, 'pending');
  assert.equal(f.calls[1].variables.id, gid);
  assert.equal(f.calls[2].where.shop, shop);
  assert.equal(f.calls[2].where.email.equals, 'owner@example.test');
  assert.equal(f.calls[2].where.email.mode, 'insensitive');
});

test('unregistered requires successful Shopify identity and no matching registration', async () => {
  assert.equal(await fixture().resolve(), null);
  for (const options of [{customer: null}, {customer: {id: 'gid://shopify/Customer/999', defaultEmailAddress: {emailAddress: 'owner@example.test'}}}, {errors:[{message:'denied'}]}, {http: 503}, {dbError:true}]) {
    await assert.rejects(fixture(options).resolve());
  }
  await assert.rejects(fixture().resolve('bad'));
});

test('conflicting identity, multiple matches, or unlinked approval never establishes access', async () => {
  for (const rows of [[{...pending, customerId:'999'}], [pending, {...pending,id:'other'}], [{...pending,status:'approved'}], [{...pending,approvalState:'verified_approved'}]]) {
    await assert.rejects(fixture({rows}).resolve());
  }
});

test('unlinked denial is a restricted status rather than a new registration', async () => {
  const row = await fixture({rows: [{...pending, status: 'denied', approvalState: 'revocation_completed'}]}).resolve();
  assert.equal(row.status, 'denied');
});

const guard = await fs.readFile('extensions-src/registration-form/guest-checkout-guard.js', 'utf8');
const code = guard.slice(guard.indexOf('  function shouldRedirectRestrictedAccountLinks()'), guard.indexOf('  function ensureShopifyAccountModalHidden()'));
test('account route is restricted until authoritative approval; merchant opt-out and theme editor are respected', () => {
  const trustedByExperience = {
    authenticated_unregistered: 'unregistered',
    registration_pending: 'pending',
    manual_review_required: 'pending',
    approval_processing: 'processing',
    revocation_incomplete: 'processing',
    rejected: 'rejected',
    approved_wholesale: 'approved',
    approved_b2b_verified: 'approved',
  };
  const context = {resolveCustomerLoggedIn: () => true, isShopifyDesignMode: () => false,
    guardConfig: {}, resolveCustomerAccountExperienceMode: () => 'direct_registration',
    registrationDestinationIsAvailable: () => true, signInRedirectEnabledInSettings: () => true,
    guardRegisterStateResolved: true, guardRegisterVerificationFailed: false, guardRegisterExperienceState: '',
    resolveTrustedRegistrationState: () => trustedByExperience[context.guardRegisterExperienceState] || 'unknown'};
  vm.runInNewContext(code, context);
  for (const state of ['authenticated_unregistered','registration_pending','approval_processing','manual_review_required','rejected','revocation_incomplete']) {
    context.guardRegisterExperienceState = state;
    assert.equal(context.shouldRedirectRestrictedAccountLinks(), true, state);
  }
  for (const state of ['approved_wholesale','approved_b2b_verified']) {
    context.guardRegisterExperienceState = state;
    assert.equal(context.shouldRedirectRestrictedAccountLinks(), false, state);
  }
  context.guardRegisterExperienceState = '';
  context.guardRegisterStateResolved = false;
  assert.equal(context.shouldRedirectRestrictedAccountLinks(), false);
  context.resolveTrustedRegistrationState = () => 'pending';
  assert.equal(context.shouldRedirectRestrictedAccountLinks(), true);
  context.resolveCustomerAccountExperienceMode = () => 'shopify_default';
  assert.equal(context.shouldRedirectRestrictedAccountLinks(), false);
});

test('config, submit and price access sync share the trusted resolver; atomic inserts recheck customer identity', async () => {
  for (const p of ['app/routes/api.config.tsx','app/routes/api.register.tsx','app/lib/price-visibility.server.ts']) {
    assert.match(await fs.readFile(p,'utf8'), /await resolveCustomerRegistration\(/);
  }
  const persistence = await fs.readFile('app/lib/registration-quota-concurrency.server.ts','utf8');
  assert.match(persistence, /existingByCustomer = await tx\.registration\.findMany/);
  assert.match(persistence, /if \(input\.hasUserEmail && trimmedUserEmail\)/);
});

const priceHelper = await fs.readFile('extensions-src/registration-form/price-visibility.js', 'utf8');
test('price messages follow signed config status without releasing price restriction', () => {
  const source = priceHelper.slice(priceHelper.indexOf('  function reconcileCustomerMessage('), priceHelper.indexOf("  document.addEventListener('approvefy:customer-experience'"));
  const classes = new Set(['approvefy-pv-restrict','approvefy-pv-cta-register']);
  let calls = 0;
  const properties = {};
  const context = {
    cfg: {cta: 'register', showPrice: false},
    document: {documentElement: {classList: {remove: v => classes.delete(v), add: v => classes.add(v)}, style: {setProperty: (name, value) => properties[name] = value}}, querySelectorAll: () => []},
    messageFor: (state, summary) => summary ? 'summary:'+state : state,
    run: () => calls++,
  };
  vm.runInNewContext(source, context);
  for (const [state, cta] of [['registration_pending','pending'], ['rejected','rejected'], ['authenticated_unregistered','register'], ['','unavailable']]) {
    context.reconcileCustomerMessage({detail:{state}});
    assert.equal(context.cfg.cta, cta);
    assert.equal(context.cfg.showPrice, false);
    assert.ok(classes.has('approvefy-pv-restrict'));
    assert.ok(classes.has('approvefy-pv-cta-'+cta));
    assert.equal(properties['--approvefy-pv-copy'], JSON.stringify(cta));
  }
  context.reconcileCustomerMessage({detail:{state:'approved_b2b_verified'}});
  assert.equal(context.cfg.cta, 'unavailable');
  assert.equal(context.cfg.showPrice, false);
  assert.equal(calls,4);
});

test('logged-in Liquid first paint uses trusted approval metafields and never unhides the form for unresolved customers', async () => {
  const liquid = await fs.readFile('extensions/registration-form/snippets/approvefy-storefront-form.liquid', 'utf8');
  assert.match(liquid, /trusted_paint/);
  assert.match(liquid, /price_access/);
  assert.match(liquid, /data-st=/);
  assert.match(liquid, /if customer/);
  assert.match(liquid, /data-approvefy-eligibility-form hidden/);
  assert.match(liquid, /pack.registration_pending_heading/);
  assert.doesNotMatch(liquid, /customer\.tags/);
});

test('authenticated pending, processing, rejected and approved registrations never classify as unregistered', async () => {
  const { loadTsModule } = await import('../lib/load-ts.mjs');
  const auth = await loadTsModule('app/lib/storefront-auth.ts');
  assert.equal(auth.deriveCustomerExperienceState({ isAuthenticated: true, hasApprovedTag: false, registration: { status: 'pending', approvalState: 'pending' } }), 'registration_pending');
  assert.equal(auth.deriveCustomerExperienceState({ isAuthenticated: true, hasApprovedTag: false, registration: { status: 'pending', approvalState: 'approval_in_progress' } }), 'approval_processing');
  assert.equal(auth.deriveCustomerExperienceState({ isAuthenticated: true, hasApprovedTag: false, registration: { status: 'pending', approvalState: 'manual_review_required' } }), 'manual_review_required');
  assert.equal(auth.deriveCustomerExperienceState({ isAuthenticated: true, hasApprovedTag: false, registration: { status: 'denied', approvalState: 'revocation_completed' } }), 'rejected');
  assert.equal(auth.deriveCustomerExperienceState({ isAuthenticated: true, hasApprovedTag: false, registration: { status: 'approved', approvalState: 'verified_approved' } }), 'approved_wholesale');
  assert.equal(auth.deriveCustomerExperienceState({ isAuthenticated: true, hasApprovedTag: false, registration: null }), 'authenticated_unregistered');
});
