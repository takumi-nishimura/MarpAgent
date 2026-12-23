const test = require("node:test");
const assert = require("node:assert/strict");
const { parseDocument, DomUtils } = require("htmlparser2");
const { createConfiguredMarp } = require("../../src/slide-map");

function render(...lines) {
    const { html, comments } = createConfiguredMarp().render(lines.join("\n"));
    return { nodes: parseDocument(html).children, comments };
}

function byClass(nodes, name) {
    return DomUtils.findAll(
        (node) => node.attribs.class?.split(/\s+/).includes(name),
        nodes,
    );
}

function tags(nodes) {
    return nodes.filter((node) => node.type === "tag").map((node) => node.name);
}

test("native columns preserve headings and use the declared track ratios inside the auto body", () => {
    const { nodes } = render(
        "## Slide",
        "",
        "<!-- columns: 3:2 -->",
        "### A",
        "",
        "first",
        "",
        "### B",
        "",
        "second",
        "",
        "<!-- column -->",
        "<!-- align: right bottom -->",
        "### C",
        "",
        "<!-- text: center -->",
        "centered",
        "",
        "<!-- /text -->",
        "<!-- /columns -->",
    );
    const [body] = byClass(nodes, "body");
    const [row] = byClass(body.children, "marpagent-columns");
    assert.match(row.attribs.style, /minmax\(0, 3fr\) minmax\(0, 2fr\)/);
    const [left, right] = byClass(row.children, "marpagent-column");
    assert.deepEqual(tags(left.children), ["h3", "p", "h3", "p"]);
    const [alignment] = byClass(right.children, "marpagent-align-bottom");
    assert.equal(
        byClass(alignment.children, "marpagent-text-center").length,
        1,
    );
    assert.equal(byClass(right.children, "marpagent-align-right").length, 1);
});

test("caption markers attach inline-formatted paragraphs to their media or table", () => {
    const { nodes, comments } = render(
        "## Slide",
        "",
        "![Image](a.png)",
        "",
        "<!-- caption -->",
        "An *image* caption",
        "",
        '<video src="clip.mp4"></video>',
        "",
        "<!-- caption -->",
        "A video caption",
        "",
        "<!-- columns -->",
        "left",
        "",
        "<!-- column -->",
        "right",
        "",
        "<!-- /columns -->",
        "<!-- caption -->",
        "A group caption",
        "",
        "Separate paragraph.",
        "",
        "<!-- caption -->",
        "A **table** caption",
        "",
        "| Name |",
        "| --- |",
        "| A |",
        "",
        "<!-- presenter note -->",
    );
    const [image, video, row] = byClass(nodes, "marpagent-captioned-media");
    assert.deepEqual(tags(image.children), ["img", "figcaption"]);
    assert.equal(
        DomUtils.findAll((node) => node.name === "em", image.children).length,
        1,
    );
    assert.equal(
        DomUtils.findAll((node) => node.name === "video", video.children)
            .length,
        1,
    );
    assert.deepEqual(tags(row.children), ["div", "figcaption"]);
    const [table] = byClass(nodes, "marpagent-captioned-table");
    assert.deepEqual(tags(table.children), ["p", "table"]);
    assert.equal(
        DomUtils.findAll((node) => node.name === "strong", table.children)
            .length,
        1,
    );
    assert.deepEqual(comments, [["presenter note"]]);
});

test("D2 and Vega-Lite fences accept explicit captions", () => {
    for (const language of ["d2", "vega-lite"]) {
        const tokens = createConfiguredMarp().markdown.parse(
            `## Slide\n\n\`\`\`${language}\nA\n\`\`\`\n\n<!-- caption -->\nDiagram caption`,
            {},
        );
        assert.ok(
            tokens.some(
                (token) => token.type === "marpagent_captioned_media_open",
            ),
            language,
        );
        assert.ok(
            tokens.some(
                (token) => token.type === "fence" && token.info === language,
            ),
            language,
        );
    }
});

test("explicit alignment can close before a column boundary", () => {
    const { nodes } = render(
        "<!-- columns -->",
        "First",
        "",
        "<!-- column -->",
        "<!-- align: center middle -->",
        "Aligned",
        "",
        "<!-- /align -->",
        "Outside",
        "",
        "<!-- /columns -->",
    );
    const [, right] = byClass(nodes, "marpagent-column");
    assert.deepEqual(tags(right.children), ["div", "p"]);
});

test("malformed and ambiguous layout blocks report their source lines", () => {
    const cases = [
        [["<!-- columns: 3:0 -->"], 3, /positive integer ratios/],
        [
            [
                "<!-- columns: 3:2:1 -->",
                "A",
                "",
                "<!-- column -->",
                "B",
                "",
                "<!-- /columns -->",
            ],
            9,
            /one ratio per column/,
        ],
        [["<!-- columns -->", "<!-- columns -->"], 4, /nested columns/],
        [["<!-- columns -->", "<!-- column -->"], 4, /empty column/],
        [
            [
                "<!-- columns -->",
                "A",
                "",
                "<!-- column -->",
                "<!-- /columns -->",
            ],
            7,
            /empty column/,
        ],
        [
            ["<!-- columns -->", "A", "", "---", "", "## Next"],
            3,
            /unclosed columns/,
        ],
        [["<!-- /columns -->"], 3, /unexpected \/columns/],
        [["<!-- align: center sideways -->"], 3, /invalid layout marker/],
        [["<!-- text: left -->", "<!-- /text -->"], 3, /empty text block/],
        [["<!-- align: left -->", "A"], 3, /unclosed align/],
        [["<!-- caption -->", "A caption"], 3, /requires adjacent media/],
        [
            ["<!-- caption -->", "### Heading"],
            3,
            /requires a following Markdown text paragraph/,
        ],
        [
            [
                "![Image](a.png)",
                "",
                "<!-- caption -->",
                "Caption",
                "",
                "| A |",
                "| --- |",
            ],
            5,
            /ambiguous/,
        ],
    ];
    for (const [lines, line, message] of cases) {
        assert.throws(
            () => render("## Slide", "", ...lines),
            (error) =>
                error.message.includes(`at line ${line}:`) &&
                message.test(error.message),
            lines.join("\n"),
        );
    }
});
