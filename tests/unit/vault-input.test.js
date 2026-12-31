const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { Marp } = require("@marp-team/marp-core");
const {
    prepareVaultInput,
    resolveVaultAsset,
} = require("../../src/vault-input");

function fixture(t) {
    const root = fs.mkdtempSync(
        path.join(fs.realpathSync(os.tmpdir()), "marp-vault-input-"),
    );
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const source = path.join(root, "Writing", "talk.md");
    fs.mkdirSync(path.dirname(source));

    function file(relative, content = "fixture") {
        const absolute = path.join(root, relative);
        fs.mkdirSync(path.dirname(absolute), { recursive: true });
        fs.writeFileSync(absolute, content);
        return absolute;
    }

    return { root, source, file };
}

const yaml = "---\nmarp: true\n---\n";
const withInput = (options, body, distribution = false) =>
    prepareVaultInput({ ...options, markdown: yaml + body, distribution });

test("preserves line endings, layout CSS and the source position of internal notes", (t) => {
    const options = fixture(t);
    const markdown = [
        "---",
        "marp: true",
        "project: '[[PrivateProject]]'",
        "tags: [internal-planning]",
        "theme: default",
        "style: |",
        "  section { --layout-gap: 10px; }",
        "---",
        "# First",
        "",
        "> [!internal]- Evidence",
        "> [[PrivateNote]]",
        ">",
        "> ![[missing.png]]",
        "",
        "---",
        "# Next",
        "",
    ].join("\r\n");
    const prepared = prepareVaultInput({ ...options, markdown });
    assert.equal(prepared.metadata.project, "[[PrivateProject]]");
    assert.match(prepared.markdown, /section \{ --layout-gap: 10px; \}/);
    assert.doesNotMatch(
        prepared.markdown,
        /PrivateProject|PrivateNote|internal-planning|missing\.png/,
    );
    assert.equal(
        prepared.markdown.split("\r\n").length,
        markdown.split("\r\n").length,
    );
    assert.equal(prepared.markdown.split("\r\n")[16], "# Next");
    assert.deepEqual(prepared.assets, []);
    assert.deepEqual(prepared.internalNotes, [
        {
            line: 11,
            endLine: 14,
            title: "Evidence",
            markdown: "[[PrivateNote]]\n\n![[missing.png]]",
        },
    ]);
});

test("distribution strips speaker notes and keeps the directives Marp actually applies", (t) => {
    const options = fixture(t);
    const markdown = [
        "# Slides",
        "",
        "<!-- _class: title -->",
        "<!--",
        "_backgroundColor: '#f5f5f5'",
        "project: private-comment-field",
        "-->",
        "<!-- speaker note --> <!-- second note --> never rendered",
        "",
        "A sentence <!-- inline presenter note --> has two parts.",
        "",
    ].join("\n");
    const local = withInput(options, markdown);
    const dist = withInput(options, markdown, true);
    assert.match(local.markdown, /speaker note/);
    assert.doesNotMatch(
        dist.markdown,
        /speaker note|second note|never rendered|inline presenter note|private-comment-field/,
    );
    assert.match(dist.markdown, /A sentence  has two parts/);
    assert.equal(
        local.markdown.split("\n").length,
        dist.markdown.split("\n").length,
    );
    const rendered = new Marp().render(dist.markdown).html;
    assert.match(rendered, /class="title"/);
    assert.match(rendered, /background-color:#f5f5f5/);
});

test("keeps Markdown code, inline code and quoted code examples literal", (t) => {
    const options = fixture(t);
    const body = [
        "```md",
        "> [!internal]- an example",
        "![[not-a-real-asset.png]]",
        "<!-- example comment -->",
        "```",
        "",
        "`![[not-a-real-asset.png]]` and `> [!internal]-`",
        "",
        "    > [!internal]- indented sample",
        "",
        "> ~~~",
        "> ![[missing.png]]",
        "> [!internal]- example in quote",
        "> ~~~",
        "",
    ].join("\n");
    assert.equal(withInput(options, body, true).markdown, yaml + body);
});

test("rejects malformed or unsupported internal notes and note transclusions", (t) => {
    const options = fixture(t);
    for (const body of [
        "> [!internal] note",
        "> [!internal]+ open note",
        "> [!internal]- Title\nsecret text",
        "> > [!internal]- nested",
        "- > [!internal]- in a list",
        "> [!internal broken",
        "[[Another note]]",
        "![[Another note.md]]",
        "<div>[[Another note]]</div>",
    ]) {
        assert.throws(
            () => withInput(options, body),
            /Vault Markdown line \d+:/,
            body,
        );
    }
});

test("requires a single valid leading Marp YAML mapping", (t) => {
    const options = fixture(t);
    for (const markdown of [
        "# No frontmatter",
        "---\nmarp: 'true'\n---\n",
        "---\nmarp: true\nmarp: true\n---\n",
        "---\nmarp: true\nproject: [bad yaml\n---\n",
        yaml + "\n---\nmarp: true\n---\n# A",
        yaml + '\n---\n{ "marp": true }\n---\n# A',
    ]) {
        assert.throws(
            () => prepareVaultInput({ ...options, markdown }),
            /YAML|marp: true/,
            markdown,
        );
    }
    const result = prepareVaultInput({
        ...options,
        markdown:
            "---\n{marp: true, theme: default, project: hidden}\n---\n# Valid flow YAML\n",
    });
    assert.doesNotMatch(result.markdown, /project/);
    assert.match(new Marp().render(result.markdown).html, /Valid flow YAML/);
});

test("stages unique embeds, Markdown, video/poster, srcset and CSS resources once", (t) => {
    const options = fixture(t);
    const image = options.file("Project/attachments/図 1.png");
    const clip = options.file("Writing/clip.mp4");
    const font = options.file("Writing/fonts/deck.woff2");
    const markdown = [
        "---",
        "marp: true",
        "style: |",
        '  @font-face { font-family: Deck; src: url("fonts/deck.woff2"); }',
        '  section { --figure: url("../Project/attachments/図 1.png"); }',
        "---",
        "# Slide",
        "",
        "![[図 1.png|800]]",
        '![width:400px](<../Project/attachments/図%201.png> "A title")',
        '<video controls poster="../Project/attachments/図%201.png">',
        '<source src="clip.mp4#t=2" type="video/mp4">',
        "</video>",
        '<img srcset="../Project/attachments/図%201.png 1x, https://example.org/hi.png 2x">',
        "<div style=\"background: url('../Project/attachments/図%201.png')\"></div>",
        '<!-- _backgroundImage: url("../Project/attachments/図 1.png") -->',
    ].join("\n");
    const result = prepareVaultInput({
        ...options,
        markdown,
        distribution: true,
    });
    const targets = new Map(
        result.assets.map((asset) => [asset.source, asset.target]),
    );
    assert.deepEqual([...targets.keys()].sort(), [image, clip, font].sort());
    for (const target of targets.values()) {
        assert.match(target, /^assets\/vault\/[a-f0-9]{64}\.[a-z0-9]+$/);
        assert.ok(result.markdown.includes(target));
    }
    assert.ok(
        result.markdown.includes(`![width:800px](<${targets.get(image)}>)`),
    );
    assert.ok(
        result.markdown.includes(
            `![width:400px](<${targets.get(image)}> "A title")`,
        ),
    );
    assert.ok(result.markdown.includes(`src="${targets.get(clip)}#t=2"`));
    assert.match(result.markdown, /https:\/\/example\.org\/hi\.png 2x/);
    assert.doesNotMatch(result.markdown, /\.\.\/Project/);
});

test("rewrites nested image links, reference links and repeated table cells", (t) => {
    const options = fixture(t);
    options.file("Writing/image.png");
    const result = withInput(
        options,
        [
            "[![alt](image.png)][target]",
            "",
            "| A | B |",
            "| --- | --- |",
            "| ![alt][target] | ![alt][target] |",
            "",
            '[target]: image.png "Title ] bracket"',
            "",
        ].join("\n"),
    );
    const target = result.assets[0].target;
    assert.ok(
        result.markdown.includes(
            `[![alt](<${target}>)](<${target}> "Title ] bracket")`,
        ),
    );
    assert.ok(
        result.markdown.includes(
            `| ![alt](<${target}> "Title ] bracket") | ![alt](<${target}> "Title ] bracket") |`,
        ),
    );
});

test("identical wiki basenames are ambiguous until the Vault-relative path is supplied", (t) => {
    const options = fixture(t);
    const image = options.file("Writing/image.png");
    options.file("Project/Attachments/image.png");
    options.file("private/only-private.png");
    assert.throws(
        () => withInput(options, "![[image.png]]"),
        /Ambiguous Vault embed/,
    );
    assert.throws(
        () => withInput(options, "![[only-private.png]]"),
        /not found/i,
    );
    assert.equal(
        resolveVaultAsset({
            ...options,
            reference: "![[Writing/image.png|800]]",
        }),
        image,
    );
    assert.equal(
        resolveVaultAsset({ ...options, reference: "image.png" }),
        image,
    );
    assert.equal(
        withInput(options, "![Nearby](image.png)").assets[0].source,
        image,
    );
});

test("rejects missing media, path escapes, private material and arbitrary notes", (t) => {
    const options = fixture(t);
    options.file("Writing/private/secret.png");
    options.file("Writing/.hidden/secret.png");
    options.file("Writing/private-research.png");
    options.file("99_System/report.png");
    options.file("Writing/Note.md");
    for (const body of [
        "![a](missing.png)",
        "![a][missing]",
        "![a](space without brackets.png)",
        "![a](../../outside.png)",
        "![a](%2e%2e/%2e%2e/outside.png)",
        "![a](/etc/example.png)",
        "![a](file:///etc/example.png)",
        "![a](private/secret.png)",
        "![a](.hidden/secret.png)",
        "![a](private-research.png)",
        "![a](../99_System/report.png)",
        "![a](Note.md)",
        "[a](Note.md)",
    ]) {
        assert.throws(
            () => withInput(options, body),
            /Vault Markdown line 4:/,
            body,
        );
    }
    const outside = path.join(path.dirname(options.root), "not-vault.md");
    assert.throws(
        () => withInput({ ...options, source: outside }, "# Contents"),
        /outside/,
    );
});

test("rejects ignored paths, escaping links and private link targets", (t) => {
    const options = fixture(t);
    execFileSync("git", ["init", "-q", options.root]);
    options.file(".gitignore", "ignored.png\n");
    options.file("Writing/ignored.png");
    options.file("Writing/private/secret.png");
    const local = options.file("Project/material.png");
    fs.symlinkSync(
        "../Project/material.png",
        path.join(options.root, "Writing", "allowed.png"),
    );
    fs.symlinkSync(
        "private/secret.png",
        path.join(options.root, "Writing", "secret.png"),
    );
    fs.symlinkSync(
        "../../unsafe.png",
        path.join(options.root, "Writing", "unsafe.png"),
    );
    for (const image of ["ignored.png", "secret.png", "unsafe.png"]) {
        assert.throws(
            () => withInput(options, `![image](${image})`),
            /private|ignored|escapes/,
        );
    }
    assert.equal(
        withInput(options, "![image](allowed.png)").assets[0].source,
        local,
    );
});

test("stages self-contained stylesheets and SVGs, detecting unsupported local dependencies", (t) => {
    const options = fixture(t);
    options.file(
        "Writing/diagram.svg",
        '<svg xmlns="http://www.w3.org/2000/svg"><use href="#marker"/></svg>',
    );
    options.file("Writing/layout.css", "section { padding: 2px; }");
    options.file("Writing/nested.css", '@import "layout.css";');
    options.file(
        "Writing/nested.svg",
        '<svg><image href="diagram.svg"/></svg>',
    );
    const output = withInput(
        options,
        '<link rel="stylesheet" href="layout.css">\n\n![[diagram.svg]]',
    );
    assert.equal(output.assets.length, 2);
    for (const body of [
        '<link rel="stylesheet" href="nested.css">',
        "![[nested.svg]]",
        '<style>figure { background-image: image-set("diagram.svg" 1x); }</style>',
        '<iframe src="private.html"></iframe>',
    ]) {
        assert.throws(() => withInput(options, body), /unsupported/i);
    }
});

test("Vault frontmatter retains the requested canvas size", (t) => {
    const { getCanvasSize } = require("../../src/canvas-size");
    const options = fixture(t);
    for (const size of ["4:3", "a4-portrait", "1200x900"]) {
        const markdown = `---\nmarp: true\nsize: ${size}\n---\n# Slide`;
        const prepared = prepareVaultInput({ ...options, markdown });
        assert.equal(getCanvasSize(prepared.markdown), size);
    }
});

test("vault exports retain deck plot settings", (t) => {
    const markdown = "---\nmarp: true\nplotPalette: colorblind\nplotStyle: white\n---\n## Results\n";
    const prepared = prepareVaultInput({ ...fixture(t), markdown, distribution: true });
    assert.match(prepared.markdown, /plotPalette: colorblind/);
    assert.match(prepared.markdown, /plotStyle: white/);
});

test("stages only logo image paths and retains display policy", (t) => {
    const options = fixture(t);
    options.file("Writing/mark.png");
    const markdown = "---\nmarp: true\nlogos:\n  - src: mark.png\n    internal: private\nlogoDisplay: cover-close\n---\n## Page";
    const result = prepareVaultInput({ ...options, markdown, distribution: true });
    assert.match(result.markdown, /cover-close/);
    assert.doesNotMatch(result.markdown, /private|mark\.png/);
    assert.match(result.markdown, /\.png/);
    assert.throws(() => prepareVaultInput({ ...options, markdown: markdown.replace("mark.png", "../outside.png"), distribution: true }));
});
