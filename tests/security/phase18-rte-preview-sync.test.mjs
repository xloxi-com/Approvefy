/**
 * Phase 18 — Message editor ↔ preview sync: empty vs missing content contract.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const effective = await loadTsModule("app/lib/email-v2/effective-content.ts");
const resolve = await loadTsModule("app/lib/email-v2/resolve-content.ts");
const render = await loadTsModule("app/lib/email-v2/render-email.ts");
const branding = await loadTsModule("app/lib/email-v2/branding.ts");
const emptyCopy = await loadTsModule("app/lib/email-v2/empty-copy.ts");
const translations = await loadTsModule("app/lib/email-v2/email-translations.ts");

const EMPTY = emptyCopy.INTENTIONAL_EMPTY_EMAIL_COPY;
const brand = {
  shopName: "TEST",
  logoUrl: "",
  primaryColor: "",
  contactEmail: "",
  shopUrl: "https://example.com",
  secondaryColor: "",
  slogan: "",
};

function modelFor(cas, locale = "en") {
  return resolve.resolveEmailRenderModel("approval", cas, null, brand, { locale });
}

test("missing Body still resolves builtin defaults (initial / Reset)", () => {
  const cas = branding.applyEmailBranding(
    { approveEmailSubject: "", approveEmailBody: "", approveEmailHeaderTitle: "" },
    branding.brandingFromLayout("corporate", { shopName: "TEST" }),
  );
  const eff = effective.resolveEffectiveEmailContent("approval", cas, {
    locale: "en",
    defaultLanguage: "en",
  });
  assert.equal(eff.message.source, "builtin");
  assert.equal(eff.message.isOverride, false);
  assert.match(eff.message.value, /Hello \{\{ customer\.first_name \}\}/);
  const html = render.renderEmailHtml(modelFor(cas));
  assert.match(html, /customer account|approved/i);
});

test("clearing the editor stores intentional-empty sentinel, not missing", () => {
  assert.equal(
    effective.storageValueForEditorInput("approval", "message", "", "en"),
    EMPTY,
  );
  assert.equal(
    effective.storageValueForEditorInput("approval", "message", "<p></p>", "en"),
    EMPTY,
  );
  assert.equal(
    effective.storageValueForEditorInput("approval", "message", "<p><br></p>", "en"),
    EMPTY,
  );
  assert.equal(
    effective.storageValueForEditorInput("approval", "message", "<p>&nbsp;</p>", "en"),
    EMPTY,
  );
  assert.equal(
    effective.storageValueForEditorInput("approval", "message", "   ", "en"),
    EMPTY,
  );
  // Builtin text still strips to missing so Save Bar stays clean on open.
  assert.equal(
    effective.storageValueForEditorInput(
      "approval",
      "heading",
      "Account approved",
      "en",
    ),
    "",
  );
});

test("intentional empty message removes body from preview and outbound HTML", () => {
  const cas = {
    approveEmailSubject: "Custom subject",
    approveEmailHeaderTitle: "Custom heading",
    approveEmailBody: EMPTY,
    approveEmailButtonText: "Sign in",
    approveEmailButtonUrl: "https://example.com/account",
  };
  const eff = effective.resolveEffectiveEmailContent("approval", cas, { locale: "en" });
  assert.equal(eff.message.value, "");
  assert.equal(eff.message.source, "empty");
  assert.equal(eff.message.isOverride, true);
  assert.equal(eff.heading.value, "Custom heading");

  const model = modelFor(cas);
  assert.equal(model.bodyHtml, "");
  assert.equal(model.headerTitle, "Custom heading");
  const html = render.renderEmailHtml(model);
  assert.doesNotMatch(html, /Hello \{\{ customer\.first_name \}\}/);
  assert.doesNotMatch(html, /Your customer account/i);
  assert.match(html, /Custom heading/);
  assert.match(html, /Sign in/);
  // No empty paragraph wrappers left for the message.
  assert.doesNotMatch(html, /<p[^>]*>\s*<br\s*\/?>\s*<\/p>/i);

  const text = render.renderEmailText(model);
  assert.doesNotMatch(text, /customer account/i);
  assert.match(text, /Custom heading/);
});

test("semantic empty helpers and normalizeEditorContentOutput", () => {
  assert.equal(effective.isSemanticallyEmptyRichContent(""), true);
  assert.equal(effective.isSemanticallyEmptyRichContent("<p></p>"), true);
  assert.equal(effective.isSemanticallyEmptyRichContent("<p><br/><br/></p>"), true);
  assert.equal(effective.isSemanticallyEmptyRichContent("<p>Hi</p>"), false);
  assert.equal(
    effective.isSemanticallyEmptyRichContent('<p><img src="https://cdn.example.com/a.png" alt="A"></p>'),
    false,
  );
  assert.equal(effective.normalizeEditorContentOutput("<p></p>"), "");
  assert.equal(effective.normalizeEditorContentOutput("<p>Keep</p>"), "<p>Keep</p>");
});

test("Reset clears to missing so builtins return; intentional empty does not", () => {
  const cas = {
    approveEmailSubject: "X",
    approveEmailHeaderTitle: "Y",
    approveEmailBody: EMPTY,
  };
  const reset = effective.resetNotificationContentDraft("approval", cas, "en", "en");
  assert.equal(reset.approveEmailBody, "");
  const eff = effective.resolveEffectiveEmailContent("approval", reset, {
    locale: "en",
    defaultLanguage: "en",
  });
  assert.equal(eff.message.source, "builtin");
  assert.match(eff.message.value, /Hello/);
});

test("desktop and mobile preview share the same empty bodyHtml contract", () => {
  const cas = { approveEmailBody: EMPTY, approveEmailHeaderTitle: "H" };
  const model = modelFor(cas);
  assert.equal(model.bodyHtml, "");
  // Live preview uses the same resolveEmailRenderModel — parity by contract.
  const workspace = read("app/components/email-templates/EmailLivePreview.tsx");
  assert.match(workspace, /resolveEmailRenderModel/);
  assert.match(workspace, /casDraft/);
});

test("translation pack preserves intentional empty without falling back to base body", () => {
  const cas = {
    approveEmailBody: "Base body still here",
    approveEmailTranslations: {
      fr: { bodyHtml: EMPTY, subject: "Sujet FR" },
    },
  };
  const localized = translations.applyEmailLocaleToCas(cas, "approval", "fr", "en");
  assert.equal(localized.approveEmailBody, EMPTY);
  const eff = effective.resolveEffectiveEmailContent("approval", cas, {
    locale: "fr",
    defaultLanguage: "en",
  });
  assert.equal(eff.message.value, "");
  assert.equal(eff.message.source, "empty");
  assert.equal(eff.subject.value, "Sujet FR");
});

test("workspace and RTE use normalize + storage helpers for sync", () => {
  const workspace = read("app/components/email-templates/EmailCustomizerWorkspace.tsx");
  const rte = read("app/components/RichTextEditor.tsx");
  assert.match(workspace, /storageValueForEditorInput/);
  assert.match(workspace, /resolveEffectiveEmailContent/);
  assert.match(rte, /normalizeEditorContentOutput/);
  assert.match(read("app/lib/email-v2/effective-content.ts"), /INTENTIONAL_EMPTY_EMAIL_COPY/);
  assert.match(read("app/lib/email-customizer.server.ts"), /isIntentionalEmptyEmailCopy/);
});
