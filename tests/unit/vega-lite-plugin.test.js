const assert = require("node:assert/strict");
const test = require("node:test");
const { Marp } = require("@marp-team/marp-core");
const plugin = require("../../scripts/vega-lite-plugin");
const hide = require("../../scripts/hide-slides-plugin");
const { prepareVegaLiteSvg } = require("../../src/vega-lite-svg");

const spec = {
    data: {
        values: [
            { 区分: "実測", 値: 24 },
            { 区分: "比較", 値: 16 },
        ],
    },
    mark: { type: "bar", clip: true },
    encoding: {
        x: { field: "区分", type: "nominal" },
        y: { field: "値", type: "quantitative" },
    },
};
const fence = (value) =>
    "\x60\x60\x60vega-lite\n" + JSON.stringify(value) + "\n\x60\x60\x60\n";
const marp = () => new Marp().use(hide).use(plugin);

test("renders repeat charts with Japanese labels and distinct local clip IDs", () => {
    const markdown = fence(spec) + "\n---\n\n" + fence(spec);
    const { html } = marp().render(markdown);
    assert.equal([...html.matchAll(/data-marpagent-vega-lite/g)].length, 2);
    assert.match(html, />実測<\/text>/);
    assert.match(html, /Noto Sans JP, Hiragino Kaku Gothic ProN, Meiryo, sans-serif/);
    const ids = [...html.matchAll(/<clipPath id="([^"]+)"/g)].map(
        (match) => match[1],
    );
    assert.equal(ids.length, 2);
    assert.equal(new Set(ids).size, 2);
    for (const id of ids) assert.ok(html.includes(`url(#${id})`));
});

test("parse-only and hidden slides skip invalid charts", () => {
    const engine = marp();
    const invalid = fence({ data: { url: "file:///dev/null" }, mark: "bar" });
    assert.doesNotThrow(() => engine.markdown.parse(invalid, {}));
    const { html } = engine.render(
        "# Hidden\n<!-- _hide: true -->\n\n" + invalid + "\n---\n# Visible",
    );
    assert.match(html, /Visible/);
    assert.doesNotMatch(html, /Hidden|vega-lite-chart/);
});

test("rejects external resources, executable expressions and malformed specifications with line information", () => {
    for (const unsafe of [
        { ...spec, data: { url: "https://example.invalid/data.json" } },
        { ...spec, mark: "image" },
        { ...spec, encoding: { href: { field: "区分" } } },
        { ...spec, transform: [{ calculate: "1", as: "computed" }] },
    ]) {
        assert.throws(() => marp().render("# Chart\n\n" + fence(unsafe)), {
            code: "VEGA_LITE_RENDER_FAILED",
            line: 3,
            message: /Markdown 3 行目/,
        });
    }
    assert.throws(
        () => marp().render("\x60\x60\x60vega-lite\n{\n\x60\x60\x60"),
        /Markdown 1 行目/,
    );
});

test("SVG validation fails closed on active markup and external paint", () => {
    const svg = (body) =>
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">${body}</svg>`;
    for (const child of [
        "<script/>",
        '<rect onclick="noop()"/>',
        '<rect style="fill:red"/>',
        '<rect fill="url(https://example.invalid/paint)"/>',
        '<rect clip-path="url(#missing)"/>',
        "<foreignObject/>",
    ])
        assert.throws(
            () => prepareVegaLiteSvg(svg(child), "test"),
            /SVG を拒否/,
        );
});

test("plots keep their typography and categories when the theme changes", () => {
    const marp = require("../../src/slide-map").createConfiguredMarp();
    const chart = fence({
        ...spec,
        mark: "line",
        encoding: { ...spec.encoding, color: { field: "区分", type: "nominal" } },
    });
    function svg(theme, settings = "") {
        const { html } = marp.render(`---\ntheme: ${theme}\n${settings}\n---\n${chart}`);
        return html.match(/<svg [^>]*class="marks"[\s\S]*?<\/svg>/)[0];
    }
    const baseline = svg("lab");
    assert.match(baseline, /Arial, Helvetica, Noto Sans JP/);
    assert.match(baseline, /#dedede/i);
    assert.match(baseline, /#4c72b0/i);
    assert.match(baseline, /stroke-width="3.3"/);
    for (const theme of ["muji", "toshiba", "folio"]) assert.equal(svg(theme), baseline);
    const custom = svg("lab", "plotStyle: white\nplotPalette: colorblind");
    assert.match(custom, /#0173b2/i);
    assert.doesNotMatch(custom, /#dedede/i);
    assert.equal(svg("lab"), baseline);
    assert.throws(() => svg("lab", "plotStyle: typo"), /plotStyle/);
    assert.throws(() => svg("lab", "plotPalette: [deep]"), /plotPalette/);
});
