/**
 * Local storefront harness for the `registration-form` theme app extension.
 *
 * Renders the extension's real Liquid (app embed + Registration Form block) with liquidjs inside a
 * minimal theme layout, and mocks the App Proxy (`/apps/customer-approval/*` and
 * `/apps/customer-approval-preview/*`) and `/cart.js`.
 * No Shopify store, app server, or database is involved.
 *
 * Usage: node tests/storefront/harness/server.mjs --ext <extensionDir> --port <port>
 *          [--latency <ms>] [--kbps <kilobits/s>] [--config-latency <ms>]
 *
 * Per-request scenario flags (query string, persisted in a cookie by /__scenario):
 *   customer=guest|approved|pending, design=1, formOff=1, embedOff=1,
 *   liquidSnap=1 (publish the storefront_form snapshot → Liquid-first form), authTabs=0
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { Liquid } from "liquidjs";
import { loadTsModule } from "../../lib/load-ts.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}

const extDir = path.resolve(arg("--ext", path.join(here, "../../../extensions/registration-form")));
const port = Number(arg("--port", "4101"));
const latencyMs = Number(arg("--latency", "0"));
const kbps = Number(arg("--kbps", "0"));
const configLatencyMs = Number(arg("--config-latency", "120"));
const themeCssKb = Number(arg("--theme-css-kb", "0"));

const SHOP = "approvefy-harness.myshopify.com";
const mockConfig = JSON.parse(fs.readFileSync(path.join(here, "mock-config.json"), "utf8"));
const { buildPublicStorefrontFormSnapshot } = await loadTsModule("app/lib/storefront-form-snapshot.ts");
const catalogs = await loadTsModule("app/lib/translations.server.ts", {
  keepServerModules: ["translations.server"],
});

/** The `storefront_form` metafield the app publishes, built from the mock form by the app's own builder. */
function storefrontFormSnapshot(showAuthTabs, locale = "en") {
  const languages = locale === "fr" ? ["en", "fr"] : ["en"];
  const built = buildPublicStorefrontFormSnapshot({
    revision: "1700000000000",
    formId: mockConfig.id,
    formType: mockConfig.formType,
    heading: mockConfig.storefrontHeading,
    description: mockConfig.storefrontDescription,
    submitButtonText: mockConfig.storefrontSubmitButtonText,
    fields: mockConfig.fields,
    appearanceMode: "default",
    appearanceCss: "",
    defaultLanguage: "en",
    languages,
    formTranslations: Object.fromEntries(languages.map((lang) => [lang, {}])),
    catalogEn: mockConfig.translations,
    catalogByLang: locale === "fr" ? { fr: catalogs.DEFAULT_TRANSLATIONS_FR } : {},
    messages: { pendingTitle: "", pendingMessage: "", successMessage: "" },
    showAuthTabs,
    shopCountryCode: "US",
  });
  if ("error" in built) throw new Error(`harness snapshot: ${built.error}`);
  return built.snapshot;
}

const engine = new Liquid({
  root: [path.join(extDir, "snippets")],
  extname: ".liquid",
  strictFilters: true,
  jsTruthy: false,
});

function registerSkipBlock(tagName) {
  const endName = `end${tagName}`;
  engine.registerTag(tagName, {
    parse(_token, remainTokens) {
      let token;
      while ((token = remainTokens.shift())) {
        if (token.name === endName) return;
      }
      throw new Error(`{% ${tagName} %} not closed`);
    },
    render() {
      return "";
    },
  });
}
registerSkipBlock("schema");
registerSkipBlock("doc");

engine.registerFilter("asset_url", (file) => `/ext-assets/${file}`);
engine.registerFilter(
  "stylesheet_tag",
  (url) => `<link href="${url}" rel="stylesheet" type="text/css" media="all" />`,
);
engine.registerFilter("preload_tag", (url, ...kw) => {
  const as = kw.find((k) => Array.isArray(k) && k[0] === "as")?.[1] || "script";
  return `<link href="${url}" as="${as}" rel="preload">`;
});

function readBlock(file) {
  const src = fs.readFileSync(path.join(extDir, "blocks", file), "utf8");
  const m = src.match(/{%\s*schema\s*%}([\s\S]*?){%\s*endschema\s*%}/);
  const schema = m ? JSON.parse(m[1]) : { settings: [] };
  const defaults = {};
  for (const s of schema.settings || []) if ("default" in s) defaults[s.id] = s.default;
  return { src, defaults };
}

function customerFor(state, scenario) {
  if (
    state !== "approved" &&
    state !== "pending" &&
    state !== "processing" &&
    state !== "rejected" &&
    state !== "revoked" &&
    state !== "unregistered" &&
    state !== "missing" &&
    state !== "b2b"
  ) {
    return null;
  }
  const access =
    state === "approved"
      ? { v: 1, src: "approvefy", st: "approved", ok: true, rev: 2 }
      : state === "pending"
        ? { v: 1, src: "approvefy", st: "pending", ok: false, rev: 1 }
        : state === "processing"
          ? { v: 1, src: "approvefy", st: "processing", ok: false, rev: 1 }
          : state === "rejected"
            ? { v: 1, src: "approvefy", st: "rejected", ok: false, rev: 1 }
            : state === "revoked"
              ? { v: 1, src: "approvefy", st: "revoked", ok: false, rev: 1 }
              : state === "unregistered"
                ? { v: 1, src: "approvefy", st: "unregistered", ok: false, rev: 1 }
                : null;
  return {
    id: state === "approved" ? 9001001 : state === "pending" ? 9001002 : 9001003,
    email: `${state}@example.com`,
    first_name: "Test",
    last_name: state === "approved" ? "Approved" : state === "pending" ? "Pending" : "Buyer",
    tags: state === "approved" ? ["status:approved"] : state === "pending" ? ["status:pending"] : [],
    "b2b?": state === "b2b" || scenario?.b2b === true,
    metafields: access
      ? { "$app:approvefy": { price_access: { value: access } } }
      : {},
  };
}

function customerAuthFor(scenario, customerId) {
  const state = customerId ? scenario.customer : "guest";
  const experienceState =
    state === "approved"
      ? "approved_wholesale"
      : state === "b2b"
        ? "approved_b2b_verified"
        : state === "pending"
          ? "registration_pending"
          : state === "processing"
            ? "approval_processing"
            : state === "rejected"
              ? "rejected"
              : state === "revoked"
                ? "revoked"
                : customerId
                  ? "authenticated_unregistered"
                  : "guest";
  return {
    accountVersion: "classic",
    collectRegistrationPassword: false,
    checkoutProtectionMode: "off",
    strictB2bMode: false,
    experienceState,
    postLoginRedirectPath: "/",
    ...(customerId ? { hasApprovedTag: state === "approved" || state === "b2b" } : {}),
  };
}

function parseScenario(req, url) {
  const cookie = Object.fromEntries(
    (req.headers.cookie || "")
      .split(";")
      .map((c) => c.trim().split("="))
      .filter((p) => p[0]),
  );
  const pick = (k, d) => url.searchParams.get(k) ?? cookie[`h_${k}`] ?? d;
  return {
    customer: pick("customer", "guest"),
    design: pick("design", "0") === "1",
    formOff: pick("formOff", "0") === "1",
    embedOff: pick("embedOff", "0") === "1",
    countryField: pick("countryField", "0") === "1",
    priceVis: pick("priceVis", "0") === "1",
    priceMode: pick("priceMode", "logged_in"),
    hideBuy: pick("hideBuy", "0") === "1",
    b2b: pick("b2b", "0") === "1",
    locale: pick("locale", "en"),
    liquidSnap: pick("liquidSnap", "0") === "1",
    registerBlock: pick("registerBlock", "0") === "1",
    configFail: pick("configFail", "0") === "1",
    keepNativeRegister: pick("keepNativeRegister", "0") === "1",
    authTabs: pick("authTabs", "1") === "1",
    submitRetry: pick("submitRetry", "0") === "1",
    guard: pick("guard", "0") === "1",
    guardOn: pick("guardOn", "0") === "1",
    guardExp: pick("guardExp", "direct_registration"),
    guardDest: pick("guardDest", "/pages/customer-registration"),
    // Dawn order: content_for_header (app embeds) precedes the theme stylesheets.
    embedFirst: pick("embedFirst", "0") === "1",
  };
}

/** Admin-synced `checkout_guard` metafield snapshot (checkoutGuardPayloadFromSettings shape). */
function checkoutGuardSnapshot(scenario) {
  return {
    redirectGuestsFromCheckout: scenario.guardOn === true,
    blockLoggedInWithoutApprovedTag: scenario.guardOn === true,
    guestCheckoutRedirectUrl: scenario.guardDest,
    loggedInCheckoutBlockedMessage: "",
    approvedTag: "status:approved",
    customerAccountExperience: scenario.guardExp,
    redirectSignInLinksToFormPage: scenario.guardExp === "direct_registration",
    registrationDestinationAvailable: true,
  };
}

/** Country select listing every country (scrollable dropdown), appended when `countryField=1`. */
const COUNTRY_FIELD = { label: "Country", type: "country", required: true, enabled: true, step: 1, showAllCountries: true };

function productCards(count, prefix) {
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return `<article class="product-card" data-product-id="${n}">
      <a href="/products/widget"><h3>${prefix} ${n}</h3></a>
      <div class="price" data-price>$19.99</div>
      <form action="/cart/add" method="post">
        <input type="hidden" name="id" value="1">
        <button type="submit" name="add">Add to cart</button>
      </form>
    </article>`;
  }).join("");
}

const PAGES = {
  "/": {
    pageType: "index",
    title: "Home",
    body: () => `
      <h1>Home</h1>
      <p>Welcome.</p>
      <section class="featured-collection">${productCards(8, "Featured")}</section>
      <button type="button" id="cart-drawer-open">Open cart</button>
      <dialog id="cart-drawer">
        <div class="cart-item">
          <div class="cart-item__price">$19.99</div>
        </div>
        <div class="totals__total-value">$19.99</div>
        <button type="submit" name="checkout" id="drawer-checkout">Check out</button>
      </dialog>`,
  },
  "/collections/all": {
    pageType: "collection",
    title: "Products",
    body: () => `
      <h1>Products</h1>
      <div id="collection-grid" class="collection-grid">${productCards(48, "Product")}</div>
      <div id="infinite-sentinel">Load more</div>`,
  },
  "/collections/vendors": {
    pageType: "collection",
    title: "Brands",
    body: () => `
      <h1>Brands</h1>
      <div class="collection-grid">${productCards(24, "Brand item")}</div>`,
  },
  "/products/widget": {
    pageType: "product",
    title: "Widget",
    body: () => `
      <h1>Widget</h1>
      <div class="price product__price">$19.99</div>
      <form action="/cart/add" method="post" id="product-form">
        <input type="hidden" name="id" value="1">
        <button type="submit" name="add" id="add-to-cart">Add to cart</button>
        <div data-shopify="payment-button" class="shopify-payment-button">
          <button type="button" class="shopify-payment-button__button" id="buy-it-now">Buy it now</button>
        </div>
      </form>
      <section class="product-recommendations">${productCards(4, "Recommended")}</section>`,
  },
  "/cart": {
    pageType: "cart",
    title: "Cart",
    body: () => `
      <h1>Cart</h1>
      <div class="cart-item"><div class="cart-item__price">$19.99</div></div>
      <div class="totals__total-value">$19.99</div>
      <form action="/cart" method="post" id="cart-form">
        <button type="submit" name="checkout" id="checkout-button">Check out</button>
      </form>`,
  },
  "/pages/customer-registration": {
    pageType: "page",
    handle: "customer-registration",
    title: "Customer registration",
    block: true,
  },
  "/pages/wholesale": { pageType: "page", handle: "wholesale", title: "Wholesale", block: true },
  "/account/register": {
    pageType: "customers/register",
    title: "Create account",
    body: () => `
      <h1>Create account</h1>
      <form method="post" action="/account" id="create_customer" accept-charset="UTF-8">
        <input type="hidden" name="form_type" value="create_customer">
        <label for="RegisterForm-email">Email</label>
        <input type="email" name="customer[email]" id="RegisterForm-email">
        <button>Create</button>
      </form>`,
  },
  "/account/login": { pageType: "customers/login", title: "Login", body: () => `<h1>Login</h1>` },
  "/checkout": { pageType: "checkout", title: "Checkout", body: () => `<h1 id="checkout-reached">Checkout</h1>` },
};

async function renderPage(pathname, scenario) {
  const page = PAGES[pathname];
  const customer = customerFor(scenario.customer, scenario);
  const priceVisibility = scenario.priceVis
    ? {
        enabled: true,
        mode: scenario.priceMode || "logged_in",
        hidePurchaseButtons: scenario.hideBuy === true,
        loginText: "Log in to see price",
        registerText: "Register to see price",
        pendingMessage: "Pending account approval",
        rejectedMessage: "Account not approved",
        b2bMessage: "B2B access required",
        unavailableMessage: "Price unavailable",
        loginBuiltin: true,
        registerBuiltin: true,
        pendingBuiltin: true,
        rejectedBuiltin: true,
        b2bBuiltin: true,
        unavailableBuiltin: true,
        registrationUrl: "/pages/customer-registration",
        i18n: {
          en: {
            login: "Log in to see price",
            register: "Register to see price",
            pending: "Pending account approval",
            rejected: "Account not approved",
            b2b: "B2B access required",
            unavailable: "Price unavailable",
            restricted: "Account not approved",
          },
          fr: {
            login: "Connectez-vous pour voir le prix",
            register: "Inscrivez-vous pour voir le prix",
            pending: "En attente d’approbation",
            rejected: "Compte non approuvé",
            b2b: "Accès B2B requis",
            unavailable: "Prix indisponible",
            restricted: "Compte non approuvé",
          },
        },
      }
    : null;
  const globals = {
    shop: {
      permanent_domain: SHOP,
      address: { country_code: "US" },
      metafields:
        priceVisibility || scenario.liquidSnap || scenario.guard
          ? {
              approvefy: {
                ...(priceVisibility ? { price_visibility: { value: priceVisibility } } : {}),
                ...(scenario.liquidSnap
                  ? { storefront_form: { value: storefrontFormSnapshot(scenario.authTabs, scenario.locale) } }
                  : {}),
                ...(scenario.guard ? { checkout_guard: { value: checkoutGuardSnapshot(scenario) } } : {}),
              },
            }
          : {},
    },
    localization: {
      country: { iso_code: "US" },
      language: { iso_code: scenario.locale || "en" },
      available_countries: [{ iso_code: "US" }, { iso_code: "CA" }, { iso_code: "GB" }],
    },
    customer,
    routes: {
      root_url: scenario.root || "/",
      account_url: "/account",
      account_login_url: "/account/login",
      account_logout_url: "/account/logout",
      storefront_login_url: "/account/login",
    },
    pages: {
      contact: { url: "/pages/contact" },
      "customer-registration": { url: "/pages/customer-registration" },
      wholesale: { url: "/pages/wholesale" },
    },
    request: {
      design_mode: scenario.design,
      page_type: page.pageType,
      path: pathname,
      locale: { iso_code: scenario.locale || "en" },
    },
    theme: { name: "Dawn" },
    page: page.pageType === "page" ? { handle: page.handle, title: page.title } : null,
    app: null,
  };

  let embedHtml = "";
  if (!scenario.embedOff) {
    const embed = readBlock("app-embed.liquid");
    const settings = { ...embed.defaults };
    if (scenario.formOff) settings.enable_custom_registration = false;
    embedHtml = await engine.parseAndRender(embed.src, { ...globals, block: { settings } }, { globals });
  }

  let content;
  if (page.block || (page.pageType === "customers/register" && scenario.registerBlock)) {
    const block = readBlock("registration-form.liquid");
    const blockHtml = await engine.parseAndRender(
      block.src,
      { ...globals, block: { settings: { ...block.defaults } } },
      { globals },
    );
    const nativeRegister = page.pageType === "customers/register" && page.body ? page.body() : "";
    content = `<div id="shopify-section-template--main" class="shopify-section"><div class="page-width"><h1 class="main-page-title">${page.title}</h1>${nativeRegister}</div></div>
      <div id="shopify-section-template--apps" class="shopify-section"><div id="shopify-block-approvefy" class="shopify-block shopify-app-block">${blockHtml}</div></div>`;
  } else {
    content = `<div class="shopify-section">${page.body()}</div>`;
  }

  const customerId = customer ? customer.id : null;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${page.title} – Harness</title>
<script>
  window.__harness = { t0: performance.now(), marks: {} };
  (function () {
    function mark(name) { if (!(name in window.__harness.marks)) window.__harness.marks[name] = Math.round(performance.now()); }
    new MutationObserver(function () {
      if (document.querySelector('#custom-registration-form, [id^="custom-registration-form-"]')) mark('formRendered');
      if (document.querySelector('.approvefy-embed-required-notice')) mark('blockNotice');
    }).observe(document.documentElement, { childList: true, subtree: true });
    window.__harnessMark = mark;
    window.__harness.cls = 0;
    window.__harness.shifts = [];
    try {
      new PerformanceObserver(function (list) {
        list.getEntries().forEach(function (e) {
          if (e.hadRecentInput) return;
          window.__harness.cls += e.value;
          window.__harness.shifts.push({ t: Math.round(e.startTime), v: Math.round(e.value * 10000) / 10000 });
        });
      }).observe({ type: 'layout-shift', buffered: true });
    } catch (e) {}
  })();
  window.Shopify = { shop: ${JSON.stringify(SHOP)}, designMode: ${scenario.design}, routes: { root: ${JSON.stringify(scenario.root || "/")} } };
  window.ShopifyAnalytics = { meta: { page: { customerId: ${customerId === null ? "undefined" : customerId} } } };
  window.__st = { cid: ${customerId === null ? "undefined" : customerId} };
</script>
${scenario.embedFirst ? `${embedHtml}\n<link rel="stylesheet" href="/theme/base.css">` : `<link rel="stylesheet" href="/theme/base.css">\n${embedHtml}`}
</head>
<body${page.pageType === "customers/register" ? ' class="template-customers-register"' : ""}>
<div id="shopify-section-header" class="shopify-section shopify-section-group-header-group section-header">
  <header class="header">
    <a href="/" class="header__heading-link" rel="home">Harness Store</a>
    <nav><a href="/products/widget">Widget</a> <a href="/cart">Cart</a></nav>
    <a href="/account" class="header__icon header__icon--account" id="header-account-link">Account</a>
  </header>
</div>
<main id="MainContent" class="content-for-layout">
${content}
</main>
<footer><a href="/pages/contact">Contact</a></footer>
</body>
</html>`;
}

const THEME_CSS =
  `body{font-family:system-ui,sans-serif;margin:0}header{display:flex;gap:16px;padding:16px;border-bottom:1px solid #ddd}main{padding:24px;max-width:960px;margin:0 auto}` +
  // Optional filler that never matches, so a realistically sized theme stylesheet competes for bandwidth.
  Array.from({ length: Math.ceil((themeCssKb * 1024) / 64) }, (_, i) =>
    `.t${i.toString(36)}-${((i * 2654435761) >>> 0).toString(36)}{margin:${i % 13}px ${i % 7}px;color:#${((i * 40503) & 0xffffff).toString(16).padStart(6, "0")}}`,
  ).join("");

function send(req, res, status, headers, body, extraDelayMs = 0) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  let out = buf;
  const h = { ...headers };
  if (/gzip/.test(req.headers["accept-encoding"] || "") && buf.length > 1024 && /text|javascript|json|css/.test(h["Content-Type"] || "")) {
    out = zlib.gzipSync(buf, { level: 9 });
    h["Content-Encoding"] = "gzip";
  }
  h["Content-Length"] = out.length;
  h["Timing-Allow-Origin"] = "*";
  const transferMs = kbps > 0 ? (out.length * 8) / kbps : 0;
  const delay = latencyMs + extraDelayMs + transferMs;
  setTimeout(() => {
    res.writeHead(status, h);
    res.end(out);
  }, delay);
}

const requestLog = [];

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;
  if (!p.startsWith("/__")) requestLog.push({ t: Date.now(), method: req.method, path: p + url.search });
  try {
    if (p === "/__log") {
      return send(req, res, 200, { "Content-Type": "application/json" }, JSON.stringify(requestLog));
    }
    if (p === "/__reset") {
      requestLog.length = 0;
      return send(req, res, 200, { "Content-Type": "text/plain" }, "ok");
    }
    if (p === "/__scenario") {
      const s = parseScenario(req, url);
      const cookies = Object.entries(s).map(([k, v]) => `h_${k}=${typeof v === "boolean" ? (v ? "1" : "0") : v}; Path=/`);
      res.writeHead(200, { "Set-Cookie": cookies, "Content-Type": "application/json" });
      return res.end(JSON.stringify(s));
    }
    if (p === "/theme/base.css") {
      return send(req, res, 200, { "Content-Type": "text/css", "Cache-Control": "no-store" }, THEME_CSS);
    }
    if (p.startsWith("/ext-assets/")) {
      const file = path.join(extDir, "assets", path.basename(p));
      if (!fs.existsSync(file)) return send(req, res, 404, { "Content-Type": "text/plain" }, "missing asset");
      const type = file.endsWith(".css")
        ? "text/css"
        : file.endsWith(".svg")
          ? "image/svg+xml"
          : "application/javascript";
      return send(req, res, 200, { "Content-Type": type, "Cache-Control": "no-store" }, fs.readFileSync(file));
    }
    if (p === "/apps/customer-approval/config" || p === "/apps/customer-approval-preview/config") {
      const customerId = url.searchParams.get("customerShopifyId");
      const payload = { ...mockConfig };
      const configScenario = parseScenario(req, url);
      if (configScenario.configFail) {
        return send(req, res, 500, { "Content-Type": "application/json", "Cache-Control": "no-store" }, JSON.stringify({ error: "config unavailable" }));
      }
      if (configScenario.countryField) payload.fields = [...mockConfig.fields, COUNTRY_FIELD];
      payload.customerApprovalSettings = {
        ...mockConfig.customerApprovalSettings,
        showAuthTabsOnRegistration: configScenario.authTabs,
        ...(configScenario.keepNativeRegister
          ? { redirectSignInLinksToFormPage: false, registrationDestinationAvailable: false }
          : {}),
      };
      if (configScenario.keepNativeRegister) {
        payload.registrationDestinationAvailable = false;
      }
      payload.customerAuth = customerAuthFor(configScenario, customerId);
      if (customerId) {
        payload.loggedInCustomerHasPendingRegistration = configScenario.customer === "pending";
        payload.storefrontCustomerTags =
          configScenario.customer === "approved" || configScenario.customer === "b2b"
            ? ["status:approved"]
            : configScenario.customer === "pending"
              ? ["status:pending"]
              : [];
      }
      return send(
        req,
        res,
        200,
        { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
        JSON.stringify(payload),
        configLatencyMs,
      );
    }
    if (
      req.method === "POST" &&
      (p === "/apps/customer-approval/register" || p === "/apps/customer-approval-preview/register") &&
      parseScenario(req, url).submitRetry
    ) {
      const attempt = requestLog.filter((entry) => entry.method === "POST" && entry.path.startsWith(p)).length;
      const payload = attempt === 1
        ? { success: false, error: "phone_already_registered" }
        : { success: true, registrationId: "harness-registration", approved: false, afterSubmit: "message" };
      return send(req, res, attempt === 1 ? 409 : 200, { "Content-Type": "application/json" }, JSON.stringify(payload));
    }
    if (p === "/apps/customer-approval/check-phone" || p === "/apps/customer-approval-preview/check-phone") {
      return send(req, res, 200, { "Content-Type": "application/json" }, JSON.stringify({ exists: false }));
    }
    if (p === "/cart.js") {
      const s = parseScenario(req, url);
      const c = customerFor(s.customer);
      return send(
        req,
        res,
        200,
        { "Content-Type": "application/json", "Cache-Control": "no-store" },
        JSON.stringify({ token: "harness", items: [], item_count: 0, customer_id: c ? c.id : null }),
      );
    }
    if (req.method === "POST" && p === "/cart/add") {
      res.writeHead(302, { Location: "/cart" });
      return res.end();
    }
    if (req.method === "POST" && p === "/cart") {
      res.writeHead(302, { Location: "/checkout" });
      return res.end();
    }
    // Markets locale prefix (`/fr/...`): Shopify serves the same template with routes.root_url "/fr".
    const localized = p.match(/^\/(fr|de)(\/.*)?$/);
    if (localized && PAGES[localized[2] || "/"]) {
      const scenario = { ...parseScenario(req, url), root: `/${localized[1]}`, locale: localized[1] };
      const html = await renderPage(localized[2] || "/", scenario);
      return send(req, res, 200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }, html);
    }
    if (PAGES[p]) {
      const html = await renderPage(p, parseScenario(req, url));
      return send(req, res, 200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }, html);
    }
    return send(req, res, 404, { "Content-Type": "text/plain" }, "not found");
  } catch (err) {
    console.error(err);
    return send(req, res, 500, { "Content-Type": "text/plain" }, String(err && err.stack ? err.stack : err));
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`storefront harness: http://127.0.0.1:${port}  ext=${extDir}`);
});
