const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { runProcess } = require("../helpers/process-group");
const { measureThemeInPage } = require("../../src/theme-metrics");

function compare(...args) {
  return runProcess(process.execPath, [path.resolve(__dirname, "../../bin/marpx.js"), ...args], {
    timeoutMs: 60000,
  });
}

test("measure rendered heading lines and visible figure area, excluding letterboxing and math", async ({ page }) => {
  await page.setContent(`<style>
    section { width: 1000px; height: 500px; position: relative; transform: scale(.6); }
    h2 { font: 30px/40px monospace; margin: 0; width: 10ch; }
    img { display: block; width: 300px; height: 100px; object-fit: contain; }
    .clip { overflow: hidden; width: 90px; }
  </style>
  <section><h2>One <em>two</em> three</h2>
    <img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='120'/%3E">
    <div class="clip"><svg width="300" height="100" viewBox="0 0 300 100"><svg width="90" height="30"/></svg></div>
    <svg viewBox="0 0 1 1" width="400" height="100"></svg>
    <header><svg width="14" height="12"></svg></header>
    <mjx-container><svg width="18" height="18"></svg></mjx-container>
    <svg width="120" height="20" style="display:none"></svg>
  </section>
  <section><div class="toc-group"><h2>First<br>Second</h2></div></section>
  <section><div class="body"><h3>Subheading</h3></div></section>`);
  const metrics = await page.locator("section").evaluateAll(measureThemeInPage);
  expect(metrics.map((item) => item.headingLines)).toEqual([2, 2, 0]);
  expect(metrics[0].figures).toEqual([
    { widthPx: 50, heightPx: 100, areaPercent: 1 },
    { widthPx: 90, heightPx: 100, areaPercent: 1.8 },
    { widthPx: 100, heightPx: 100, areaPercent: 2 },
  ]);
  expect(metrics[0].largestFigurePercent).toBe(2);
  expect(metrics[2].largestFigurePercent).toBeNull();
});

test("Vault comparison keeps source identity and creates an offline navigable gallery", async ({ page }, testInfo) => {
  test.setTimeout(90000);
  // The repository ignores test-results, so Vault mode correctly refuses
  // to load sources placed there.
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), "marpx-comparison-vault-"));
  const deck = path.join(vault, "talk.md");
  const source = `---
marp: true
theme: muji
size: 800x520
paginate: true
---
<!-- _paginate: skip -->
# Overview

> [!internal]- Queue
> private-agenda [[Not available]]

<!-- speaker-secret -->

---

<!-- _hide: true -->
## Hidden-secret

---

<!-- theme: toshiba -->
## A heading long enough to wrap across lines on a narrow canvas

~~~text
${"private-code-".repeat(18)}
~~~
`;
  const output = testInfo.outputPath("gallery.html");
  let result;
  try {
    fs.writeFileSync(deck, source);
    result = await compare(deck, "--vault", vault, "--compare-themes", "lab,folio", "-o", output, "--format", "json");
    expect(fs.readFileSync(deck, "utf8")).toBe(source);
    expect(fs.readdirSync(vault)).toEqual(["talk.md"]);
  } finally {
    fs.rmSync(vault, { recursive: true, force: true });
  }
  expect(result.status, result.stderr).toBe(0);
  const report = JSON.parse(result.stdout);
  expect(report.themes).toEqual(["lab", "folio"]);
  expect(report.slides.map((s) => [s.slide, s.renderedSlide, s.page])).toEqual([[1, 1, null], [3, 2, 1]]);
  expect(report.slides[0].differences).toEqual([]);
  expect(report.slides[1].differences).toContain("codeOverflow");
  expect(result.stdout).not.toContain("long-heading");
  for (const variant of report.slides[1].variants) {
    expect([variant.widthPx, variant.heightPx]).toEqual([800, 520]);
    expect(variant.headingLines).toBeGreaterThan(1);
    expect(variant.codeOverflow[0].horizontalPx).toBeGreaterThan(0);
    expect(variant.findings).toContainEqual({ ruleId: "code-export-overflow", severity: "warning" });
  }
  const html = fs.readFileSync(output, "utf8");
  for (const data of [html, result.stdout]) {
    expect(data).not.toMatch(/private-agenda|speaker-secret|Hidden-secret|private-code-|Not available/);
    expect(data).not.toContain(vault);
  }
  expect(result.stdout).not.toContain("base64");
  const requests = [];
  page.on("request", (request) => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  await page.goto(pathToFileURL(output).href);
  const current = page.locator("section:visible");
  await expect(current).toHaveAccessibleName(/Unnumbered/);
  await expect(current.locator("article")).toHaveCount(2);
  // Marp's bare template fits the canvas to the browser viewport. The
  // PNG dimensions can scale while the slide geometry stays unchanged.
  await expect(page.getByText(/800 × 520 px/)).toBeVisible();
  await expect.poll(() => current.locator("img").evaluateAll((images) =>
    images.every((img) => img.naturalWidth > 0 &&
      Math.abs(img.naturalWidth - img.naturalHeight * 800 / 520) < 2))).toBe(true);
  await page.keyboard.press("ArrowRight");
  await expect(current).toHaveAccessibleName(/Page 1.*Source 3/);
  await current.getByRole("button", { name: /Enlarge folio/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Previous slide" }).click();
  const filter = page.getByRole("combobox", { name: "Filter slides" });
  await filter.selectOption("changed");
  await expect(current).toHaveAccessibleName(/Page 1/);
  await filter.selectOption("all");
  await page.getByRole("button", { name: "Previous slide" }).click();
  await filter.selectOption("review");
  await expect(current).toHaveAccessibleName(/Page 1/);
  await expect(page.getByRole("button", { name: "Previous slide" })).toBeDisabled();
  await page.setViewportSize({ width: 375, height: 760 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect(requests).toEqual([]);
});

test("a selected comparison reports only the requested slide and --strict fails on its errors", async ({}, testInfo) => {
  test.setTimeout(90000);
  const deck = testInfo.outputPath("slides.md");
  fs.writeFileSync(deck, "---\ntheme: lab\npaginate: true\n---\n<!-- _paginate: skip -->\n# Cover\n\n---\n\n## Data\n\n![](missing.png)\n");
  const result = await compare(deck, "1", "--compare-themes", "muji,toshiba", "--strict", "--format", "json");
  expect(result.status, result.stderr).toBe(1);
  const report = JSON.parse(result.stdout);
  expect(report.slides).toHaveLength(1);
  expect(report.slides[0].renderedSlide).toBe(2);
  expect(report.totals.every((t) => t.errors > 0)).toBe(true);
  const clean = await compare(deck, "rendered:1", "--compare-themes", "muji,toshiba", "--strict");
  expect(clean.status, clean.stderr).toBe(0);
  expect(clean.stdout).toContain("errors: 0");
  expect(fs.readdirSync(path.dirname(deck))).toEqual(["slides.md"]);
});
