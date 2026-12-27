import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import esbuild from "esbuild";
import { extractFunctions, loadTsModule } from "../lib/load-ts.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const dates = await loadTsModule("app/lib/hydration-safe-date.ts");

function listTsx(dir) {
  const out = [];
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listTsx(rel));
    else if (entry.name.endsWith(".tsx")) out.push(rel);
  }
  return out;
}

const adminTsx = [...listTsx("app/routes"), ...listTsx("app/components")];

describe("Admin SSR/hydration stability (React #418/#425/#423)", () => {
  const iso = "2026-01-02T23:30:00.000Z";

  test("pre-hydration dates use a fixed locale and UTC, independent of the runtime", () => {
    for (const opts of [dates.DATE_TIME_DEFAULT, dates.DATE_TIME_MEDIUM, dates.DATE_SHORT]) {
      assert.equal(
        dates.formatDateForRender(iso, false, opts),
        new Date(iso).toLocaleString("en-US", { ...opts, timeZone: "UTC" }),
      );
    }
    assert.match(dates.formatDateForRender(iso, false, dates.DATE_SHORT), /Jan 2, 2026/);
  });

  test("explicit locale is kept before hydration; browser zone/locale after", () => {
    assert.equal(
      dates.formatDateForRender(iso, false, dates.DATE_SHORT, "de"),
      new Date(iso).toLocaleString("de", { ...dates.DATE_SHORT, timeZone: "UTC" }),
    );
    assert.equal(
      dates.formatDateForRender(iso, true, dates.DATE_TIME_MEDIUM),
      new Date(iso).toLocaleString(undefined, dates.DATE_TIME_MEDIUM),
    );
  });

  test("empty and invalid values render nothing instead of 'Invalid Date'", () => {
    for (const value of [null, undefined, "", "not-a-date"]) {
      assert.equal(dates.formatDateForRender(value, false, dates.DATE_SHORT), null);
      assert.equal(dates.formatDateForRender(value, true, dates.DATE_SHORT), null);
    }
  });

  test("admin UI never formats dates with the runtime locale/time zone during render", () => {
    for (const rel of adminTsx) {
      assert.doesNotMatch(read(rel), /\.toLocale(?:Date|Time)?String\(/, rel);
    }
  });

  test("customers list timestamps use UTC days until hydration; calendar days are zone-free", () => {
    const rel = "app/routes/app.customers._index.tsx";
    const src = read(rel);
    const re = /const CALENDAR_DAY_RE = [^;]+;/.exec(src)?.[0];
    assert.ok(re);
    const { code } = esbuild.transformSync(
      `${re}\n${extractFunctions(rel, ["parseLocalDate", "formatDisplayDate"])}\nreturn formatDisplayDate;`,
      { loader: "ts" },
    );
    const formatDisplayDate = new Function(code)();
    const previousTz = process.env.TZ;
    process.env.TZ = "Asia/Colombo";
    try {
      assert.equal(formatDisplayDate("2026-12-26T20:00:00.000Z", false), "26/12/2026");
      assert.equal(formatDisplayDate("2026-12-26T20:00:00.000Z", true), "27/12/2026");
      assert.equal(formatDisplayDate("2026-12-27", false), "27/12/2026");
      assert.equal(formatDisplayDate("2026-12-27", true), "27/12/2026");
      assert.equal(formatDisplayDate("", false), "");
    } finally {
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    }
    assert.match(src, /formatDisplayDate\(createdAt, hydrated\)/);
    assert.match(src, /formatDisplayDate\(updatedAt \|\| createdAt, hydrated\)/);
  });

  test("style elements never take CSS as a text child", () => {
    // SSR HTML-escapes text children (`"` → `&quot;`, `>` → `&gt;`) but <style> is raw text, so the
    // browser keeps the entities and hydration sees different text.
    for (const rel of adminTsx) {
      assert.doesNotMatch(read(rel), /<style>\s*\{/, rel);
    }
  });

  test("form builder row ids come from the loader, not from render", () => {
    const src = read("app/routes/app.form-builder.tsx");
    const loaderStart = src.indexOf("export const loader");
    const loaderEnd = src.indexOf("export const action", loaderStart);
    assert.ok(loaderStart >= 0 && loaderEnd > loaderStart);
    assert.match(
      src.slice(loaderStart, loaderEnd),
      /config\.fields = assignSortKeys\(config\.fields as FormField\[\]\);/,
    );
  });

  test("page breadcrumbs are links (Polaris breadcrumb-actions slot)", () => {
    for (const rel of adminTsx) {
      assert.doesNotMatch(read(rel), /<s-button[^>]*slot="breadcrumb-actions"/, rel);
    }
    const breadcrumb = read("app/components/PageBreadcrumbLink.tsx");
    assert.match(breadcrumb, /<s-link slot="breadcrumb-actions" href=\{mergeEmbedParamsForAppPath\(to, searchParams\)\}>/);
  });
});
