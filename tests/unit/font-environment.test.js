const test = require("node:test");
const assert = require("node:assert/strict");

const { auditFontEnvironmentInPage } = require("../../src/visual-overflow");
const { supportsVisualChecks } = require("./helpers/visual-support");

async function auditWithFakeLocalFonts(
  t,
  { fontFamily, hidden = false, loadableSources = [], variableSources = [] },
) {
  if (!(await supportsVisualChecks())) {
    t.skip("Chromium is unavailable in this environment.");
    return null;
  }
  const { chromium } = require("playwright");
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(
      `<svg data-marpit-svg><foreignObject width="500" height="200"><section id="1" ${hidden ? "hidden" : ""}><p style="font-family:${fontFamily}">Font probe text</p></section></foreignObject></svg>`,
    );
    await page.evaluate(
      ({ sources, variableSources: variable }) => {
        window.__fontProbes = [];
        window.__fontSourcesByFamily = {};
        window.FontFace = class {
          constructor(family, source, descriptors) {
            this.family = family;
            this.source = source;
            this.weight = descriptors?.weight;
            window.__fontSourcesByFamily[family] = source;
            window.__fontProbes.push({
              source,
              weight: this.weight,
            });
          }

          async load() {
            if (sources.some((source) => this.source.includes(source))) {
              return this;
            }
            throw new Error("missing local test font");
          }
        };
        document.fonts.add = () => {};
        document.fonts.delete = () => {};
        HTMLCanvasElement.prototype.getContext = function getContext() {
          return {
            font: "",
            measureText() {
              const [weight] = this.font.split(" ").map(Number);
              const family = this.font.split(" ").slice(2).join(" ");
              const source = window.__fontSourcesByFamily[family] || "";
              const varies = variable.some((entry) => source.includes(entry));
              return { width: varies ? 100 + weight * 0.01 : 100 };
            },
          };
        };
      },
      { sources: loadableSources, variableSources },
    );
    const audit = await page.evaluate(auditFontEnvironmentInPage);
    const probes = await page.evaluate(() => window.__fontProbes);
    return { audit, probes };
  } finally {
    await browser.close();
  }
}

test("custom unrelated font stacks do not trigger the Noto local-font probe", async (t) => {
  const result = await auditWithFakeLocalFonts(t, {
    fontFamily:
      "'Noto Sans JP Custom', 'Brand, Noto Sans JP, Sans', sans-serif",
  });
  if (!result) return;

  assert.equal(result.audit.status, "not-required");
  assert.equal(result.audit.usedByRender, false);
  assert.deepEqual(result.audit.weights, []);
  assert.deepEqual(result.probes, []);
});

test("a used Noto stack probes family and macOS variable instance names", async (t) => {
  const result = await auditWithFakeLocalFonts(t, {
    fontFamily: "'Noto Sans JP', sans-serif",
  });
  if (!result) return;

  assert.equal(result.audit.status, "checked");
  assert.equal(result.audit.usedByRender, true);
  assert.deepEqual(result.audit.missingWeights, ["400", "700"]);
  const sources = result.probes.map((probe) => probe.source);
  assert.ok(sources.includes('local("Noto Sans JP")'));
  assert.ok(sources.includes('local("NotoSansJP-Regular")'));
  assert.ok(sources.includes('local("NotoSansJP-Thin")'));
  assert.ok(result.probes.every((probe) => probe.weight === "100 900"));
});

test("macOS variable Thin and Regular instances satisfy regular and bold probes", async (t) => {
  for (const instance of ["NotoSansJP-Thin", "NotoSansJP-Regular"]) {
    const result = await auditWithFakeLocalFonts(t, {
      fontFamily: "'Noto Sans JP', sans-serif",
      loadableSources: [instance],
      variableSources: [instance],
    });
    if (!result) return;

    assert.equal(result.audit.status, "checked");
    assert.deepEqual(result.audit.missingWeights, []);
    assert.deepEqual(
      result.audit.weights.map((probe) => [
        probe.weight,
        probe.available,
        probe.matchedName,
      ]),
      [
        ["400", true, instance],
        ["700", true, instance],
      ],
    );
  }
});

test("a static Regular face does not satisfy the bold probe", async (t) => {
  const result = await auditWithFakeLocalFonts(t, {
    fontFamily: "'Noto Sans JP', sans-serif",
    loadableSources: ["NotoSansJP-Regular"],
  });
  if (!result) return;

  assert.deepEqual(result.audit.missingWeights, ["700"]);
  assert.deepEqual(
    result.audit.weights.map((probe) => [probe.weight, probe.available]),
    [
      ["400", true],
      ["700", false],
    ],
  );
});

test("Noto in hidden content alone does not trigger an advisory", async (t) => {
  const result = await auditWithFakeLocalFonts(t, {
    fontFamily: "'Noto Sans JP', sans-serif",
    hidden: true,
  });
  if (!result) return;
  assert.equal(result.audit.status, "not-required");
  assert.deepEqual(result.probes, []);
});
