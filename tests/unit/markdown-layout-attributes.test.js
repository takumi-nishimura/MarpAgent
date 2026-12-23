const test = require("node:test");
const assert = require("node:assert/strict");
const { parseDocument, DomUtils } = require("htmlparser2");
const { createConfiguredMarp } = require("../../src/slide-map");

function render(...lines) {
    const { html } = createConfiguredMarp().render(lines.join("\n"));
    return parseDocument(html).children;
}

function byClass(nodes, name) {
    return DomUtils.findAll(
        (node) => node.attribs.class?.split(/\s+/).includes(name),
        nodes,
    );
}

function classes(node) {
    return node.attribs.class.split(/\s+/);
}

test("standalone attributes apply to the following Markdown block", () => {
    const nodes = render(
        "## Slide",
        "",
        '<!-- class="text-xl3" -->',
        "Evidence",
        "",
        '<!-- class="split-heading" style="margin-top: 12px" -->',
        "### Result",
        "",
        '<!-- class="wide-table" style="margin-inline: auto" -->',
        "| Name | Count |",
        "| --- | ---: |",
        "| A | 3 |",
        "",
        '<!-- class="compact-list" -->',
        "- one",
        "- two",
        "",
        '<!-- class="quoted" style="margin-left: 24px" -->',
        "> quoted evidence",
        "",
        '<!-- class="attention" -->',
        "> [!IMPORTANT]",
        "> Alert body",
    );

    const [paragraph] = DomUtils.findAll(
        (node) => node.name === "p" && DomUtils.getText(node) === "Evidence",
        nodes,
    );
    assert.deepEqual(classes(paragraph), ["text-xl3"]);
    assert.equal(paragraph.attribs["data-marpagent-text-size"], "true");

    const [heading] = DomUtils.findAll((node) => node.name === "h3", nodes);
    assert.deepEqual(classes(heading), ["split-heading"]);
    assert.equal(heading.attribs.style, "margin-top: 12px");

    const [table] = DomUtils.findAll((node) => node.name === "table", nodes);
    assert.deepEqual(classes(table), ["wide-table"]);
    assert.equal(table.attribs.style, "margin-inline: auto");

    const [list] = DomUtils.findAll((node) => node.name === "ul", nodes);
    assert.deepEqual(classes(list), ["compact-list"]);

    const [quote] = DomUtils.findAll(
        (node) => node.name === "blockquote",
        nodes,
    );
    assert.deepEqual(classes(quote), ["quoted"]);
    assert.equal(quote.attribs.style, "margin-left: 24px");

    const [alert] = byClass(nodes, "important");
    assert.ok(classes(alert).includes("attention"));
});

test("attributes on a caption paragraph merge with the caption class", () => {
    const nodes = render(
        "## Slide",
        "",
        "![Image](a.png)",
        "",
        "<!-- caption -->",
        '<!-- class="text-sm" style="margin-top: 4px" -->',
        "A caption",
    );
    const [caption] = DomUtils.findAll(
        (node) => node.name === "figcaption",
        nodes,
    );
    assert.deepEqual(
        new Set(classes(caption)),
        new Set(["marpagent-caption", "text-sm"]),
    );
    assert.equal(caption.attribs.style, "margin-top: 4px");
});

test("nested Markdown divs keep authored classes and styles", () => {
    const nodes = render(
        "## Slide",
        "",
        '<!-- div class="comparison" style="gap: 24px" -->',
        "Outer",
        "",
        '<!-- div class="evidence-card" style="padding: 12px" -->',
        "Inner",
        "",
        "<!-- /div -->",
        "After",
        "",
        "<!-- /div -->",
    );
    const [outer] = byClass(nodes, "comparison");
    assert.equal(outer.attribs.style, "gap: 24px");
    const [inner] = byClass(outer.children, "evidence-card");
    assert.equal(inner.attribs.style, "padding: 12px");
    assert.equal(DomUtils.getText(inner).trim(), "Inner");
    assert.match(DomUtils.getText(outer), /After/);
});

test("divs compose inside and around complete column groups", () => {
    const nodes = render(
        "## Slide",
        "",
        '<!-- div class="outer" -->',
        "<!-- columns -->",
        "Left",
        "",
        '<!-- div class="inside-column" -->',
        "Nested",
        "",
        "<!-- /div -->",
        "<!-- column -->",
        "Right",
        "",
        "<!-- /columns -->",
        "<!-- /div -->",
    );
    const [outer] = byClass(nodes, "outer");
    assert.equal(byClass(outer.children, "marpagent-columns").length, 1);
    const [left] = byClass(outer.children, "marpagent-column");
    assert.equal(byClass(left.children, "inside-column").length, 1);
});

test("column and columns attributes merge without losing track ratios", () => {
    const nodes = render(
        "## Slide",
        "",
        '<!-- columns: 2:3 class="comparison" style="gap: 36px" -->',
        "Left",
        "",
        '<!-- column class="interpretation" style="align-self: center" -->',
        "Right",
        "",
        "<!-- /columns -->",
    );
    const [row] = byClass(nodes, "marpagent-columns");
    assert.ok(classes(row).includes("comparison"));
    assert.match(row.attribs.style, /gap: 36px/);
    assert.match(
        row.attribs.style,
        /--marpagent-column-tracks: minmax\(0, 2fr\) minmax\(0, 3fr\)/,
    );

    const [left, right] = byClass(row.children, "marpagent-column");
    assert.deepEqual(classes(left), ["marpagent-column"]);
    assert.ok(classes(right).includes("interpretation"));
    assert.equal(right.attribs.style, "align-self: center");
});

test("attribute directives report isolated, duplicate, unsupported, and boundary uses", () => {
    const cases = [
        [["<!-- class=x -->"], 3, /expected quoted class or style/],
        [
            ['<!-- class="text-xl3" -->'],
            3,
            /requires a following Markdown block/,
        ],
        [
            [
                '<!-- class="text-xl3" -->',
                '<!-- style="margin-top: 8px" -->',
                "Evidence",
            ],
            4,
            /duplicate attribute directive/,
        ],
        [
            ['<!-- class="legacy" -->', "<div>legacy HTML</div>"],
            3,
            /not supported for this block/,
        ],
        [
            [
                "<!-- columns -->",
                "Left",
                "",
                '<!-- class="crossing" -->',
                "<!-- column -->",
                "Right",
                "",
                "<!-- /columns -->",
            ],
            6,
            /requires a following Markdown block/,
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

test("div misuse and column boundary crossings report source lines", () => {
    const cases = [
        [["<!-- /div -->"], 3, /unexpected \/div/],
        [['<!-- div class="open" -->', "Content"], 3, /unclosed div block/],
        [
            [
                "<!-- columns -->",
                "Left",
                "",
                '<!-- div class="crossing" -->',
                "Inside",
                "",
                "<!-- column -->",
                "Right",
                "",
                "<!-- /columns -->",
            ],
            6,
            /unclosed div block/,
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

test("captioned images keep block attributes on the figure", () => {
    const nodes = render(
        "## Slide",
        "",
        '<!-- class="hero" style="opacity: 0.5" -->',
        "![Sample](sample.png)",
        "",
        "<!-- caption -->",
        "Sample caption",
    );
    const [figure] = byClass(nodes, "marpagent-captioned-media");
    assert.ok(classes(figure).includes("hero"));
    assert.equal(figure.attribs.style, "opacity: 0.5");
});
