const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const test = require("node:test");
const { prepareVaultInput } = require("../../src/vault-input");
const { extractVaultFile } = require("../../src/vault-extract");
const { createConfiguredMarp } = require("../../src/slide-map");
const { lintSource } = require("../../src/authoring-diagnostics");

function vault(t, body) {
    const root = fs.realpathSync(
        fs.mkdtempSync(path.join(os.tmpdir(), "native-writing-")),
    );
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const source = path.join(root, "talk.md");
    const markdown = "---\nmarp: true\n---\n" + body;
    fs.writeFileSync(source, markdown);
    return { root, source, markdown };
}

test("Vault layout survives publication without becoming a speaker note", (t) => {
    const input = vault(
        t,
        `## 実験

<!-- columns: 3:2 -->
<!-- align: center middle -->
<!-- _poster: cover.jpg -->

![[clip.mp4]]

<!-- caption -->
実験の映像

<!-- column -->

### 手順

説明

<!-- /columns -->

<!-- private cue -->

> [!internal]- sources
> private context
`,
    );
    for (const file of ["clip.mp4", "cover.jpg"])
        fs.writeFileSync(path.join(input.root, file), "fixture");
    const { slides } = extractVaultFile(input);
    assert.deepEqual(
        slides[0].speakerNotes.map((n) => n.text),
        ["private cue"],
    );
    assert.match(slides[0].text, /実験の映像/);
    assert.doesNotMatch(slides[0].text, /columns|caption|private/);
    const output = prepareVaultInput({ ...input, distribution: true });
    assert.equal(output.assets.length, 2);
    const { html, comments } = createConfiguredMarp().render(output.markdown);
    assert.match(html, /marpagent-columns/);
    assert.match(html, /<video [^>]*poster="assets\/vault\/[^"]+\.jpg"/);
    assert.match(
        html.replaceAll("\u200b", ""),
        /<figcaption[^>]*>実験の映像<\/figcaption>/,
    );
    assert.doesNotMatch(html, /private cue|private context/);
    assert.deepEqual(comments.flat(), []);
    const print = prepareVaultInput({
        ...input,
        distribution: true,
        staticMedia: true,
    });
    const printed = createConfiguredMarp().render(print.markdown).html;
    assert.match(
        printed,
        /<figure class="marpagent-captioned-media">\s*<img src="assets\/vault\/[^"]+\.jpg"/,
    );
    assert.doesNotMatch(printed, /<video\b/);
    assert.deepEqual(lintSource(input), []);
    assert.equal(fs.readFileSync(input.source, "utf8"), input.markdown);
});

test("layout lint ignores illustrated HTML and reports source lines", (t) => {
    const input = vault(
        t,
        "## Demo\n\n`<div>`\n\n~~~html\n<div>\n<!-- column -->\n~~~\n\n<div>legacy</div>",
    );
    const findings = lintSource(input);
    assert.equal(findings.length, 1);
    assert.match(findings[0], /:13: /);
    fs.writeFileSync(
        input.source,
        "---\nmarp: true\nstyle: |\n  p {color:red}\n---\n## Test",
    );
    assert.match(lintSource(input)[0], /:3: /);
});

test("Vault indexes visible callout titles and captions without treating layout as prose", (t) => {
    const input = vault(
        t,
        "## Title\n\n![[plot.png]]\n\n<!-- caption -->\nObservation window\n\n> [!important]\n> Result\n\n> [!note] Follow up\n> Details",
    );
    fs.writeFileSync(path.join(input.root, "plot.png"), "fixture");
    const { buildVaultAssetCatalog } = require("../../src/vault-assets");
    const catalog = buildVaultAssetCatalog({
        vaultRoot: input.root,
        metadata: false,
    });
    assert.match(
        catalog.assets[0].references[0].origin.context,
        /Observation window/,
    );
    const { slides } = extractVaultFile(input);
    assert.match(slides[0].text, /Follow up/);
    const { html } = createConfiguredMarp().render(
        prepareVaultInput(input).markdown,
    );
    assert.match(html, /class="important"/);
    assert.doesNotMatch(html, /\[!important\]/);
});

test("block attributes keep Vault search, notes and distribution separate", (t) => {
    const input = vault(
        t,
        `## Results

<!-- div class="col" style="gap: 36px;" -->
<!-- div -->

<!-- class="text-xl3" -->

12.25

<!-- /div -->
<!-- div -->

### System 2

<!-- /div -->
<!-- /div -->

<!-- private cue -->

> [!internal]- sources
> private context
`,
    );
    assert.deepEqual(lintSource(input), []);
    const { slides } = extractVaultFile(input);
    assert.deepEqual(
        slides[0].speakerNotes.map((n) => n.text),
        ["private cue"],
    );
    assert.match(slides[0].text, /12\.25/);
    assert.match(slides[0].text, /System 2/);
    assert.doesNotMatch(slides[0].text, /text-xl3|private|gap:|div class/);
    const output = prepareVaultInput({ ...input, distribution: true });
    const { html, comments } = createConfiguredMarp().render(output.markdown);
    assert.match(html, /<div class="col" style="gap: 36px;">/);
    assert.match(html, /<p [^>]*class="text-xl3"[^>]*>12\.25/);
    assert.match(html, /<h3[^>]*>System 2/);
    assert.doesNotMatch(html, /private/);
    assert.deepEqual(comments.flat(), []);
});
