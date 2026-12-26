const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { buildSlideMap } = require("../../src/slide-map");
const { resolveThemes, selectSlides, compareThemes, metricDifferences } = require("../../src/theme-comparison");

const cli = path.resolve(__dirname, "../../bin/marpx.js");

test("metric differences include smaller figures and exclude theme names", () => {
  const lab = { theme: "lab", headingLines: 1, figures: [{ areaPercent: 30 }, { areaPercent: 8 }] };
  const folio = { ...lab, theme: "folio" };
  assert.deepEqual(metricDifferences([lab, folio]), []);
  const changed = { ...folio, figures: [{ areaPercent: 30 }, { areaPercent: 5 }], headingLines: 2 };
  assert.deepEqual(metricDifferences([lab, folio, changed]), ["headingLines", "figures"]);
});

test("theme selection preserves order and accepts only distinct compiled names", () => {
  assert.deepEqual(resolveThemes("muji, lab"), ["muji", "lab"]);
  assert.equal(resolveThemes("all")[0], "lab");
  for (const name of ["lab", "muji", "folio", "toshiba"]) assert.ok(resolveThemes("all").includes(name));
  for (const list of ["lab,lab", "lab", "lab,../folio", "lab,folio.css", "", "all,lab", "lab,,folio"]) {
    assert.throws(() => resolveThemes(list), /Unknown theme|distinct theme/);
  }
});

test("comparisons resolve skips, hidden slides, repeated pages and unnumbered positions", () => {
  const map = buildSlideMap(`---
paginate: true
---
<!-- _paginate: skip -->
# Cover

---

<!-- _hide: true -->
## Hidden

---

## First

---

<!-- _paginate: hold -->
## Same page
`);
  assert.deepEqual(selectSlides(map).map((s) => s.slide), [1, 3, 4]);
  assert.equal(selectSlides(map, "1")[0].slide, 3);
  assert.equal(selectSlides(map, "rendered:1")[0].slide, 1);
  assert.equal(selectSlides(map, "rendered:3")[0].slide, 4);
  for (const selector of ["0", "2", "rendered:4", "-1", "1e1", "1.5", "", "rendered:"]) {
    assert.throws(() => selectSlides(map, selector), /positive displayed|was not found/);
  }
  assert.equal(selectSlides(buildSlideMap("# A\n\n---\n\n# B"), "2")[0].slide, 2);
  assert.throws(() => selectSlides([]), /no visible slides/);
});

test("comparison rejects incompatible modes and formats before rendering", () => {
  for (const [extra, message] of [
    [["--html"], /conflicting options/],
    [["--format", "sarif"], /text\|json/],
    [["-o", "input.md"], /\.html output/],
    [["rendered:1", "2"], /Usage/],
  ]) {
    const result = spawnSync(process.execPath,
      [cli, "input.md", "--compare-themes", "lab,folio", ...extra], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  }
});

test("comparison never overwrites a source alias or publishes a failed render", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marpx-compare-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const deck = path.join(dir, "talk.md");
  const alias = path.join(dir, "input.html");
  const output = path.join(dir, "gallery.html");
  fs.writeFileSync(deck, "## Example\n");
  fs.linkSync(deck, alias);
  await assert.rejects(compareThemes(deck, { themes: "all", output: alias }), /replace its source/);
  fs.writeFileSync(output, "previous");
  const run = (...args) => spawnSync(process.execPath,
    [cli, deck, "--compare-themes", ...args], {
      encoding: "utf8",
      env: { ...process.env, MARP_AGENT_FORCE_VISUAL_CHECK_FAILURE: "1" },
    });
  const failure = run("-o", output);
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /Forced visual check failure/);
  assert.equal(failure.stdout, "");
  assert.equal(fs.readFileSync(output, "utf8"), "previous");
  const inside = run("--vault", dir, "-o", output);
  assert.equal(inside.status, 1);
  assert.match(inside.stderr, /outside the Vault/);
  assert.equal(fs.readFileSync(deck, "utf8"), "## Example\n");
});
