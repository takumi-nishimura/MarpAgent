const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "../..");
const {
  buildDesignContent,
  createThemeFiles,
  normalizeThemeName,
  parseArgs,
} = require("../../scripts/new-theme.js");

function withTempRepo(fn) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "marpagent-theme-"));
  try {
    return fn(tempRoot);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

function seedDesignTemplate(tempRoot) {
  fs.mkdirSync(path.join(tempRoot, "template"));
  fs.copyFileSync(path.join(repoRoot, "template/theme-design.md"), path.join(tempRoot, "template/theme-design.md"));
}

test("new-theme scaffolds design, theme source, and fixture", () => {
  withTempRepo((tempRoot) => {
    seedDesignTemplate(tempRoot);

    const created = createThemeFiles({
      repoRoot: tempRoot,
      name: "plain",
      sourceUrl: "https://example.com/brand",
    });

    assert.deepEqual(
      created.map((filePath) => path.relative(tempRoot, filePath)).sort(),
      [
        "designs/plain/DESIGN.md",
        "fixtures/plain-slide.md",
        "themes/src/plain.css",
        "themes/src/plain/_body.css",
        "themes/src/plain/_cover.css",
      ],
    );

    const design = fs.readFileSync(
      path.join(tempRoot, "designs", "plain", "DESIGN.md"),
      "utf8",
    );
    assert.match(design, /^name: Plain$/m);
    assert.match(design, /^# Plain Design$/m);
    assert.match(design, /Scaffold source: https:\/\/example\.com\/brand/);
    assert.match(design, /^  accent-strong:/m);
    assert.doesNotMatch(design, /MarpAgent Lab is/);

    const css = fs.readFileSync(
      path.join(tempRoot, "themes", "src", "plain.css"),
      "utf8",
    );
    assert.match(css, /@theme plain/);
    assert.doesNotMatch(css, /fonts\.(googleapis|gstatic)\.com/);
    assert.match(css, /var\(--font-body-md\), var\(--font-ja-fallback\)/);
    assert.match(css, /@size 16:9 1280px 720px/);
    assert.match(
      css,
      /@import "\.\/_generated\/plain-design-tokens\.css" theme\(static\);/,
    );
    assert.match(css, /@import "tailwindcss" source\(none\);/);
    assert.doesNotMatch(css, /@source\s+"/);
    assert.match(css, /@import "\.\/_shared\/_safelist\.css";/);

    assert.match(css, /@import "\.\/_shared\/_covers\.css";/);
    assert.match(css, /@import "\.\/plain\/_body\.css";\s*@import "\.\/_shared\/_body-choices\.css";/);

    const cover = fs.readFileSync(
      path.join(tempRoot, "themes", "src", "plain", "_cover.css"),
      "utf8",
    );
    assert.match(cover, /section\.title:where\(:not\(\.cover-plain, \.cover-photo/);
    assert.match(cover, /--cover-copy-width: 92%/);
    assert.match(cover, /\.cover-folio/);

    const fixture = fs.readFileSync(
      path.join(tempRoot, "fixtures", "plain-slide.md"),
      "utf8",
    );
    assert.match(fixture, /theme: plain/);
    assert.match(fixture, /Plain Theme/);
  });
});

test("new-theme scaffolds an independent design without the lab theme", () => {
  withTempRepo((tempRoot) => {
    seedDesignTemplate(tempRoot);

    const design = buildDesignContent(
      tempRoot,
      "source-heavy",
      "https://example.com/design",
    );

    assert.match(design, /^name: Source Heavy$/m);
    assert.match(design, /^# Source Heavy Design$/m);
    assert.match(design, /Scaffold source: https:\/\/example\.com\/design/);
    assert.match(design, /^  display:/m);
    assert.match(design, /^  slide-heading:\n    fontSize: \d+px$/m);
  });
});

test("new-theme validates and normalizes theme names", () => {
  assert.equal(normalizeThemeName("Muji"), "muji");
  assert.equal(normalizeThemeName("muji-lab2"), "muji-lab2");

  assert.throws(() => normalizeThemeName("bad name"), /Theme name must match/);
  assert.throws(() => normalizeThemeName("bad--name"), /repeated or trailing/);
  assert.throws(() => normalizeThemeName("bad-"), /repeated or trailing/);
});

test("new-theme refuses to overwrite scaffold files unless forced", () => {
  withTempRepo((tempRoot) => {
    seedDesignTemplate(tempRoot);
    createThemeFiles({ repoRoot: tempRoot, name: "plain" });

    assert.throws(
      () => createThemeFiles({ repoRoot: tempRoot, name: "plain" }),
      /Refusing to overwrite existing path/,
    );

    assert.doesNotThrow(() =>
      createThemeFiles({ repoRoot: tempRoot, name: "plain", force: true }),
    );
  });
});

test("new-theme parses source and build options", () => {
  assert.deepEqual(parseArgs(["plain"]), {
    name: "plain",
    sourceUrl: "",
    force: false,
    build: true,
  });
  assert.deepEqual(
    parseArgs([
      "plain",
      "--source-url",
      "https://example.com/brand",
      "--force",
      "--no-build",
    ]),
    {
      name: "plain",
      sourceUrl: "https://example.com/brand",
      force: true,
      build: false,
    },
  );
});
