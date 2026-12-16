const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { extractPreparedVault } = require("../../src/vault-extract");

const cli = path.resolve(__dirname, "../../bin/marpx-extract.js");

test("extracts headings, text, notes and media with Marp slide identity", () => {
  const lines = [
    "---",
    "paginate: true",
    "style: |",
    "  section { background-image: url(cover.png); }",
    "---",
    "# **表紙** <span>Title</span>",
    "<!-- _paginate: skip -->",
    "",
    "A line of text with `code` and ![figure](cover.png).",
    "continued <!-- Inline cue -->",
    "",
    "<!-- prettier-ignore -->",
    "<!-- Speaker cue",
    "second line -->",
    "",
    "---",
    "<!-- _hide: true -->",
    "# Hidden reference slide",
    "",
    "<video poster='poster.png' src='recording.mp4'></video>",
    "",
    "---",
    "Setext heading",
    "===",
    "",
    "```d2",
    "a -> b",
    "<!-- This is part of the code. -->",
    "```",
    "",
    "<script>invisible()</script>",
    "<div>HTML text &amp; symbols</div>",
  ];
  const assets = [{ line: 20, reference: "recording.mp4" }];
  const internalNotes = [{ line: 15, text: "Internal note" }];
  const metadata = { title: "Deck" };

  const result = extractPreparedVault({
    source: "talk/slide.md",
    markdown: "\uFEFF" + lines.join("\r\n"),
    assets,
    internalNotes,
    metadata,
  });

  assert.equal(result.schemaVersion, 1);
  assert.equal(result.source, "talk/slide.md");
  assert.deepEqual(result.metadata, metadata);
  assert.deepEqual(result.assets, assets);
  assert.deepEqual(result.internalNotes, internalNotes);
  assert.deepEqual(
    result.slides.map(
      ({
        slide,
        renderedSlide,
        sectionId,
        page,
        hidden,
        line,
        endLine,
        heading,
      }) => [
        slide,
        renderedSlide,
        sectionId,
        page,
        hidden,
        line,
        endLine,
        heading,
      ],
    ),
    [
      [1, 1, "1", null, false, 6, 15, "表紙 Title"],
      [2, null, null, null, true, 17, 21, "Hidden reference slide"],
      [3, 2, "3", 1, false, 23, 32, "Setext heading"],
    ],
  );
  assert.deepEqual(result.slides[0].speakerNotes, [
    { line: 10, text: "Inline cue" },
    { line: 13, text: "Speaker cue\nsecond line" },
  ]);
  assert.deepEqual(result.slides[1].speakerNotes, []);
  assert.doesNotMatch(result.slides[0].text, /cue|Internal|ignore|cover\.png/);
  assert.match(result.slides[0].text, /A line of text with code/);
  assert.match(
    result.slides[2].text,
    /a -> b\n<!-- This is part of the code\. -->/,
  );
  assert.match(result.slides[2].text, /HTML text & symbols/);
  assert.doesNotMatch(result.slides[2].text, /invisible/);
  assert.ok(result.slides.every((slide) => !Object.hasOwn(slide, "raw")));
  assert.deepEqual(result.assetReferences, [
    { reference: "cover.png", line: 4, slide: null },
    { reference: "cover.png", line: 9, slide: 1 },
    { reference: "poster.png", line: 20, slide: 2 },
    { reference: "recording.mp4", line: 20, slide: 2 },
  ]);
});

test("preserves heading dividers, empty slides and duplicate displayed pages", () => {
  const result = extractPreparedVault({
    source: "slide.md",
    markdown:
      "---\npaginate: true\nheadingDivider: 2\n---\n# A\n\n## B\n<!-- _paginate: hold -->\n\n---\n\n---\n\n# C",
    assets: [],
    internalNotes: [],
    metadata: {},
  });
  assert.deepEqual(
    result.slides.map(({ heading, line, page }) => [heading, line, page]),
    [
      ["A", 5, 1],
      ["B", 7, 1],
      [null, 11, 2],
      [null, 13, 3],
      ["C", 14, 4],
    ],
  );
});

test("reports the source lines of notes and media in table cells", () => {
  const result = extractPreparedVault({
    source: "slide.md",
    markdown:
      "| header <!-- head --> |\n|---|\n| ![figure][ref] <img src='photo.jpg'> <!-- cell --> |\n\n[ref]: figure.png",
    assets: [],
    internalNotes: [],
    metadata: {},
  });
  assert.deepEqual(result.slides[0].speakerNotes, [
    { line: 1, text: "head" },
    { line: 3, text: "cell" },
  ]);
  assert.deepEqual(result.assetReferences, [
    { line: 3, slide: 1, reference: "figure.png" },
    { line: 3, slide: 1, reference: "photo.jpg" },
  ]);
});

function withVault(t) {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "vault-extract-"));
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));
  const root = path.join(sandbox, "Vault");
  fs.mkdirSync(root);
  const run = (...args) =>
    spawnSync(process.execPath, [cli, "--vault", root, ...args], {
      cwd: root,
      encoding: "utf8",
    });
  return { root, sandbox, run };
}

test("CLI outputs one JSON document without running Vault config or generating files", (t) => {
  const { root, run } = withVault(t);
  fs.writeFileSync(
    path.join(root, "marp.config.js"),
    'throw new Error("untrusted config");',
  );
  fs.writeFileSync(
    path.join(root, "slide.md"),
    "---\nmarp: true\n---\n# A\n\n<!-- Speaker cue -->\n\n```mermaid\nflowchart LR\na --> b\n```\n\n> [!internal]- Preparation\n> Internal cue\n\n![[figure.png]]\n",
  );
  fs.writeFileSync(
    path.join(root, "figure.png"),
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lS8AAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const result = run("slide.md");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.source, "slide.md");
  assert.equal(payload.slides[0].heading, "A");
  assert.deepEqual(payload.slides[0].speakerNotes, [
    { line: 6, text: "Speaker cue" },
  ]);
  assert.match(payload.slides[0].text, /flowchart LR/);
  assert.doesNotMatch(payload.slides[0].text, /Internal cue/);
  assert.deepEqual(payload.internalNotes, [
    {
      line: 13,
      endLine: 14,
      title: "Preparation",
      markdown: "Internal cue",
    },
  ]);
  assert.equal(payload.assets.length, 1);
  assert.equal(path.basename(payload.assets[0].source), "figure.png");
  assert.deepEqual(payload.assetReferences, [
    {
      reference: payload.assets[0].target,
      line: 16,
      slide: 1,
    },
  ]);
  assert.deepEqual(fs.readdirSync(root).sort(), [
    "figure.png",
    "marp.config.js",
    "slide.md",
  ]);
});

test("CLI rejects a source outside the Vault, including file and directory symlinks", (t) => {
  const { root, sandbox, run } = withVault(t);
  const outside = path.join(sandbox, "private.md");
  fs.writeFileSync(outside, "# private");
  fs.symlinkSync(outside, path.join(root, "link.md"), "file");
  fs.symlinkSync(sandbox, path.join(root, "linked"), "dir");

  for (const source of [outside, "link.md", "linked/private.md"]) {
    const result = run(source);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /inside the selected Vault/);
  }
});

test("CLI rejects a media symlink that leaves the Vault", (t) => {
  const { root, sandbox, run } = withVault(t);
  fs.writeFileSync(path.join(sandbox, "outside.svg"), "<svg/>");
  fs.symlinkSync("../outside.svg", path.join(root, "link.svg"), "file");
  fs.writeFileSync(
    path.join(root, "slide.md"),
    "---\nmarp: true\n---\n![](link.svg)\n",
  );
  const result = run("slide.md");
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /asset path escapes the selected Vault/);
});
