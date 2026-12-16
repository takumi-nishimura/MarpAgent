const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { prepareVaultInput } = require("../../src/vault-input");
const { createConfiguredMarp } = require("../../src/slide-map");

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "vault-media-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const source = path.join(root, "slides.md");
    for (const file of ["replay.mp4", "replay.jpg", "other.mp4"]) {
        fs.writeFileSync(path.join(root, file), "");
    }
    return (body, { distribution = true, header = "" } = {}) =>
        prepareVaultInput({
            root,
            source,
            distribution,
            markdown: `---\nmarp: true\n${header}---\n\n${body}`,
        });
}

test("Vault video and poster form one standalone HTML block with stable source lines", (t) => {
    const prepare = fixture(t);
    const body = [
        "# Results",
        "",
        "<!-- _poster: replay.jpg -->",
        "",
        "![[replay.mp4]]",
        "",
        "> [!internal]- Hide",
        "> ![[unavailable.mp4]]",
        "> <!-- _poster: unavailable.jpg -->",
        "",
        "---",
        "",
        "# Next",
        "",
        "![[other.mp4]]",
    ].join("\r\n");
    for (const distribution of [false, true]) {
        const { markdown, assets, internalNotes } = prepare(body, {
            distribution,
        });
        assert.equal(markdown.split("\r\n").length, body.split("\r\n").length);
        assert.equal(internalNotes.length, 1);
        assert.doesNotMatch(markdown, /unavailable|_poster|internal/);
        assert.equal(assets.length, 3);
        const poster = assets.find(({ source }) =>
            source.endsWith("replay.jpg"),
        ).target;
        const marp = createConfiguredMarp();
        const blocks = marp.markdown
            .parse(markdown, {})
            .filter(
                (token) =>
                    token.type === "html_block" &&
                    token.content.startsWith("<figure><video "),
            );
        assert.equal(blocks.length, 2);
        assert.match(
            blocks[0].content,
            /<video controls preload="none" src="[^"]+\.mp4" poster="[^"]+\.jpg"><\/video>/,
        );
        assert.ok(blocks[0].content.includes(poster));
        assert.doesNotMatch(blocks[1].content, /poster=/);
        assert.match(marp.render(markdown).html, /<video controls/);
    }
});

test("Vault video errors identify the source line", (t) => {
    const prepare = fixture(t);
    const cases = [
        ["![[missing.mp4]]", /line 5:.*not found/i],
        [
            "<!-- _poster: missing.jpg -->\n\n![[replay.mp4]]",
            /line 5:.*not found/i,
        ],
        [
            "<!-- _poster: replay.mp4 -->\n\n![[replay.mp4]]",
            /line 5:.*unsupported/i,
        ],
        ["<!-- _poster: replay.jpg -->", /line 5:.*same slide/i],
        ["![[replay.mp4]]\n\n![[other.mp4]]", /line 7:.*one video/i],
        ["> ![[replay.mp4]]", /line 5:.*standalone/i],
        ["![[replay.mp4]]\nfollowing prose", /line 5:.*standalone/i],
        [
            "![[replay.mp4]]\n\n<!-- _poster: replay.jpg -->\n<!-- _poster: replay.jpg -->",
            /line 8:.*one poster/i,
        ],
    ];
    for (const [body, error] of cases)
        assert.throws(() => prepare(body), error);
    assert.doesNotThrow(() =>
        prepare("# A\n\n![[replay.mp4]]\n\n# B\n\n![[other.mp4]]", {
            header: "headingDivider: 1\n",
        }),
    );
});

test("lowercase Obsidian callouts render escaped titles and keep internal notes private", (t) => {
    const prepare = fixture(t);
    const { markdown } = prepare(
        [
            "> [!important] 主要な結果 <b>文字</b>",
            "> Body",
            "",
            "> [!NOTE]",
            "> GitHub",
            "",
            "> [!INTERNAL]- Private title",
            "> Private body",
        ].join("\n"),
    );
    const { html } = createConfiguredMarp().render(markdown);
    assert.match(html, /class="important callout-titled"/);
    assert.match(
        html.replaceAll("\u200b", ""),
        /主要な結果 &lt;b&gt;文字&lt;\/b&gt;/,
    );
    assert.match(html, /<p>Body<\/p>/);
    assert.match(html, /class="note"/);
    assert.doesNotMatch(html, /Private title|Private body/);
});
