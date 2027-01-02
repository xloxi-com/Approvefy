import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { extractFunctions } from "../lib/load-ts.mjs";
const runtime = "extensions-src/registration-form/registration-form.js";

test("guest Liquid success removes the form, auth tabs and any stale submit errors", () => {
  const root = {
    querySelector: () => null,
  };
  const mount = { innerHTML: "<form>previous form & error</form>" };
  const paint = new Function("liquidRegistrationRoot", "hideCustomerStateChrome",
    `${extractFunctions(runtime, ["paintStatusIntoMount"])}; return paintStatusIntoMount;`)(
    () => root,
    () => assert.fail("guest markup has no eligibility hold; must replace mount"),
  );
  const status = '<div class="approvefy-status-panel" role="status">Application under review</div>';
  paint(mount, status);
  assert.equal(mount.innerHTML, status);
  assert.doesNotMatch(mount.innerHTML, /<form>|previous form/);
});

test("a guest success is retained on focus revalidation only while identity is stable", () => {
  let refreshed = 0;
  const revalidate = new Function("cfg", "registrationMountNode", "registrationIdentityIsStable",
    "isRegistrationFormDirty", "approvefyRevalidateInFlight", "fetchFreshConfig", "refreshConfigAndForm",
    `${extractFunctions(runtime, ["revalidatePreservingResolvedUi"])}; return revalidatePreservingResolvedUi;`)(
    { customerLoggedIn: false },
    () => ({ getAttribute: () => "guest_submitted" }),
    () => true,
    () => false,
    false,
    () => assert.fail("same guest submission must not fetch and remount form"),
    () => { refreshed++; },
  );
  revalidate();
  assert.equal(refreshed, 0);
});

test("a logged-in duplicate pending submit switches to the pending screen instead of a form warning", () => {
  const src = fs.readFileSync(runtime, "utf8");
  assert.match(
    src,
    /if \(cfg\.customerLoggedIn && isPendingDuplicate\) \{\s*await statusModuleReady;\s*setLoggedInPendingSubmittedSession\(\);\s*clearStoredApprovalConfigCache\(\);\s*mountLoggedInPendingHtml\(buildLoggedInPendingSubmittedHtml\(\)\);/,
  );
});

test("logged-in Liquid status retains the eligible hold and resets the old status modifier", () => {
  const classes = new Set(["approvefy-status-panel--pending"]);
  const slot = {
    innerHTML: "",
    appendChild(inner) { this.inner = inner; },
  };
  const root = {
    classList: { add(...values) { values.forEach(v => classes.add(v)); } },
    querySelector(selector) { return selector.includes("eligibility-form") ? {} : slot; },
    setAttribute() {},
  };
  const newInner = {};
  const panel = {
    className: "approvefy-status-panel approvefy-status-panel--approved",
    querySelector: () => newInner,
    getAttribute: () => "approved",
  };
  let holdHidden = false;
  const paint = new Function("liquidRegistrationRoot", "hideCustomerStateChrome", "clearLiquidStatusMode",
    "setFormHoldHidden", "document", "setRegHidden",
    `${extractFunctions(runtime, ["paintStatusIntoMount"])}; return paintStatusIntoMount;`)(
    () => root, () => {}, () => classes.delete("approvefy-status-panel--pending"),
    (_, hidden) => { holdHidden = hidden; },
    { createElement: () => ({ querySelector: () => panel }) },
    () => {},
  );
  const mount = { innerHTML: "existing hold" };
  paint(mount, "new approved panel");
  assert.equal(mount.innerHTML, "existing hold");
  assert.equal(holdHidden, true);
  assert.equal(classes.has("approvefy-status-panel--pending"), false);
  assert.equal(classes.has("approvefy-status-panel--approved"), true);
  assert.equal(slot.inner, newInner);
});
