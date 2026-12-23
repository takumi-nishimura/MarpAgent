const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { createThemeRepo } = require("./helpers/theme-repo");

const repoRoot = path.join(__dirname, "../..");

function runNodeScript(scriptPath, args, timeout = 30000) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: repoRoot,
    encoding: "utf8",
    timeout,
  });
}

test("validate-deck fails when --report-dir value is missing", () => {
  const result = runNodeScript("scripts/validate-deck.js", [
    "fixtures/clean-slide.md",
    "--report-dir",
  ]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Option --report-dir requires a directory path\./);
});

test("generate-outline fails when --output value is missing", () => {
  const result = runNodeScript("scripts/generate-outline.js", [
    "fixtures/good-brief.md",
    "--output",
  ]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Option --output requires a file path\./);
});

test("marpx export modes are mutually exclusive", () => {
  for (const args of [
    ["fixtures/clean-slide.md", "--pdf", "--pptx"],
    ["fixtures/clean-slide.md", "--pdf", "--html"],
    ["fixtures/clean-slide.md", "--pptx", "--images", "png"],
    ["fixtures/clean-slide.md", "--html", "--screenshot", "1"],
    ["fixtures/clean-slide.md", "--images", "png", "--lint"],
    ["fixtures/clean-slide.md", "--zip", "--html"],
  ]) {
    const result = runNodeScript("bin/marpx.js", args);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /conflicting options/);
  }
});

test("marpx --images rejects an unsupported format", () => {
  const result = runNodeScript("bin/marpx.js", [
    "fixtures/clean-slide.md",
    "--images",
    "gif",
  ]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /--images must be "png" or "jpeg"/);
});

test("marpx --screenshot rejects invalid and out-of-range rendered positions", () => {
  const args = ["fixtures/paginate-skip-slide.md", "--screenshot"];
  for (const selector of ["", "rendered:", "rendered:0", "rendered:-1", "rendered:1.5", "rendered:2x"]) {
    const result = runNodeScript("bin/marpx.js", [...args, selector]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /rendered:N/);
  }
  const result = runNodeScript("bin/marpx.js", [...args, "rendered:4"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /rendered position 4 was not found/);
});

test("marpx --images defaults to png and requires a file", () => {
  const result = runNodeScript("bin/marpx.js", ["--images"]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /file path required for --images/);
});

test("marpx --output requires an export, screenshot, or outline mode", () => {
  for (const args of [
    ["fixtures/clean-slide.md", "--output", "out.html"],
    ["fixtures/clean-slide.md", "--lint", "--output", "out.html"],
  ]) {
    const result = runNodeScript("bin/marpx.js", args);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /--output can only be used with/);
  }
});

test("marpx --autofix requires -v or --lint", () => {
  const result = runNodeScript("bin/marpx.js", [
    "fixtures/clean-slide.md",
    "--autofix",
  ]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /--autofix can only be used with/);
});

test("marpx rejects validator-only options in serve mode", () => {
  for (const args of [["--strict"], ["--format", "json"]]) {
    const result = runNodeScript("bin/marpx.js", args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /can only be used with --validate/);
  }
});

test("marpx --dry-run requires --autofix", () => {
  const result = runNodeScript("bin/marpx.js", [
    "fixtures/clean-slide.md",
    "-v",
    "--dry-run",
  ]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /--dry-run requires --autofix/);
});

test("marpx --pdf requires a file path", () => {
  const result = runNodeScript("bin/marpx.js", ["--pdf"]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /file path required for --pdf/);
});

test("marpx --paper requires --new", () => {
  const result = runNodeScript("bin/marpx.js", [
    "decks/foo/paper.md",
    "--paper",
  ]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /--paper can only be used with --new/);
});

test("marpx --poster reports replacement", () => {
  const result = runNodeScript("bin/marpx.js", [
    "-n",
    "decks/foo",
    "--poster",
  ]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /--poster has been replaced by --paper/);
});

test("marpx theme scaffold options require --theme-new", () => {
  for (const args of [
    ["--source-url", "https://example.com/design"],
    ["--no-build"],
  ]) {
    const result = runNodeScript("bin/marpx.js", args);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /can only be used with --theme-new/);
  }
});

test("marpx --force requires a mode supporting explicit overwrite", () => {
  const result = runNodeScript("bin/marpx.js", ["--force"]);

  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /--force can only be used with --new, --theme-new, --outline, or --zip/,
  );
});

test("marpx --outline refuses to overwrite an existing outline without --force", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "marpx-outline-"));
  const briefPath = path.join(tempDir, "brief.md");
  const outlinePath = path.join(tempDir, "outline.md");

  try {
    fs.copyFileSync(
      path.join(repoRoot, "fixtures", "good-brief.md"),
      briefPath,
    );
    fs.writeFileSync(outlinePath, "hand-edited outline\n");

    const refused = runNodeScript("bin/marpx.js", [briefPath, "--outline"]);

    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /refusing to overwrite/);
    assert.match(refused.stderr, /--force/);
    assert.match(refused.stderr, /--output/);
    assert.equal(
      fs.readFileSync(outlinePath, "utf8"),
      "hand-edited outline\n",
    );

    const forced = runNodeScript("bin/marpx.js", [
      briefPath,
      "--outline",
      "--force",
    ]);

    assert.equal(forced.status, 0, forced.stderr);
    assert.match(forced.stderr, /deprecated/i);
    assert.match(forced.stderr, /slide\.md/);
    assert.doesNotMatch(forced.stdout, /deprecated/i);
    const outline = fs.readFileSync(outlinePath, "utf8");
    assert.match(outline, /# Outline/);
    assert.equal(outline.includes("hand-edited outline"), false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("marpx --theme-new forwards scaffold options", () => {
  const root = createThemeRepo();
  const themeName = "test-theme";

  try {
    const result = runNodeScript(path.join(root, "bin/marpx.js"), [
      "--theme-new",
      themeName,
      "--source-url",
      "https://example.com/design",
      "--no-build",
    ]);

    assert.equal(result.status, 0, result.stderr || result.stdout);
    const design = fs.readFileSync(
      path.join(root, "designs", themeName, "DESIGN.md"),
      "utf8",
    );
    assert.match(design, /Scaffold source: https:\/\/example\.com\/design/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("marpx --slide-map locates a displayed page in text and JSON", () => {
  const args = ["fixtures/paginate-skip-slide.md", "--slide-map"];
  const text = runNodeScript("bin/marpx.js", args);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^2\t2\t1\t11-13$/m);

  const json = runNodeScript("bin/marpx.js", [...args, "--format", "json"]);
  assert.equal(json.status, 0, json.stderr);
  const [cover, firstPage] = JSON.parse(json.stdout);
  assert.equal(cover.page, null);
  assert.deepEqual(firstPage, {
    slide: 2, renderedSlide: 2, sectionId: "2", page: 1, hidden: false,
    line: 11, endLine: 13,
  });
});

test("marpx --slide-map reports invalid inputs", () => {
  for (const args of [
    [], ["missing.md"], ["one.md", "two.md"],
    ["fixtures/clean-slide.md", "--format", "sarif"],
    ["fixtures/clean-slide.md", "--preview"],
  ]) {
    const result = runNodeScript("bin/marpx.js", ["--slide-map", ...args]);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.trim());
  }
});

test("marpx --reading-map prints visible headings with their identities", () => {
  const args = ["fixtures/paginate-skip-slide.md", "--reading-map"];
  const text = runNodeScript("bin/marpx.js", args);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Slide 2 \(rendered 2, page 1, lines 11-13\)/);
  const json = runNodeScript("bin/marpx.js", [...args, "--format", "json"]);
  assert.equal(json.status, 0, json.stderr);
  const rows = JSON.parse(json.stdout);
  assert.equal(rows[1].heading, "Page 1");
  assert.deepEqual(rows[1].images, []);
  assert.equal(runNodeScript("bin/marpx.js", [...args, "--slide-map"]).status, 1);
  assert.equal(runNodeScript("bin/marpx.js", [...args, "--format", "sarif"]).status, 1);
});
