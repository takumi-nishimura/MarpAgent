const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { findSlideIdByDisplayedPage, resolveScreenshotTarget } = require("../../src/marp-pagination");

const repoRoot = path.join(__dirname, "../..");
const configPath = path.join(repoRoot, "marp.config.js");
const paginationFixtureDeckPath = path.join(
  repoRoot,
  "fixtures",
  "paginate-skip-slide.md",
);

test("findSlideIdByDisplayedPage accounts for paginate skip", () => {
  assert.deepEqual(
    findSlideIdByDisplayedPage(paginationFixtureDeckPath, configPath, 1),
    {
      slideId: "2",
      displayedPage: 1,
      slide: 2,
      renderedSlide: 2,
    },
  );
});

test("findSlideIdByDisplayedPage skips hidden slides", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marp-agent-hide-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const deckPath = path.join(dir, "slide.md");
  fs.writeFileSync(
    deckPath,
    `---
marp: true
paginate: true
---

# Page 1

---

<!-- hide: true -->

# Hidden

---

# Page 2

---

<!-- _hide: true -->

# Hidden backup
`,
  );

  assert.deepEqual(findSlideIdByDisplayedPage(deckPath, configPath, 2), {
    slideId: "3",
    displayedPage: 2,
    slide: 3,
    renderedSlide: 2,
  });
  assert.equal(findSlideIdByDisplayedPage(deckPath, configPath, 3), undefined);
});

test("findSlideIdByDisplayedPage uses the rendered position without page numbers", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marp-agent-nopage-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const deckPath = path.join(dir, "slide.md");
  fs.writeFileSync(
    deckPath,
    "# One\n\n---\n\n<!-- _hide: true -->\n\n# Hidden\n\n---\n\n# Three\n",
  );

  assert.deepEqual(findSlideIdByDisplayedPage(deckPath, configPath, 2), {
    slideId: "3",
    displayedPage: null,
    slide: 3,
    renderedSlide: 2,
  });
  assert.equal(findSlideIdByDisplayedPage(deckPath, configPath, 3), undefined);
  assert.deepEqual(resolveScreenshotTarget(deckPath, configPath, "2"), { slideId: "3", suffix: "p2" });
});

test("screenshot selectors can target an unnumbered cover and a repeated page after a hidden slide", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marp-agent-selector-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const deck = path.join(dir, "slide.md");
  fs.writeFileSync(deck, [
    "---\nmarp: true\npaginate: true\n---\n\n<!-- _paginate: skip -->\n\n# Cover",
    "# Numbered",
    "<!-- _hide: true -->\n\n# Hidden",
    "<!-- _paginate: hold -->\n\n# Same page number",
  ].join("\n\n---\n\n"));

  const target = (selector) => resolveScreenshotTarget(deck, configPath, selector);
  assert.deepEqual(target("rendered:1"), { slideId: "1", suffix: "r1" });
  assert.deepEqual(target("1"), { slideId: "2", suffix: "p1" });
  assert.deepEqual(target("rendered:3"), { slideId: "4", suffix: "r3" });
  assert.throws(() => target("rendered:4"), /rendered position 4 was not found/);
});
