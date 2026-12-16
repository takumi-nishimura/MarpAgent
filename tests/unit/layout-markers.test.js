const assert = require("node:assert/strict");
const test = require("node:test");
const { layoutMarker, parseLayoutMarker } = require("../../src/layout-markers");

test("layout attributes preserve quoted CSS and its exact offset for Vault staging", () => {
    for (const prefix of ["", "div ", "columns: 2:3 ", "column "]) {
        const css = "background: url('sample A.png'); --accent: red;";
        const source = layoutMarker(
            `  <!-- ${prefix}style = "${css}" class='text-xl3 centered' -->  `,
        );
        const { command, attributes, styleRange } = parseLayoutMarker(source);
        assert.equal(command, prefix.trim() || "attributes");
        assert.deepEqual(attributes, {
            style: css,
            class: "text-xl3 centered",
        });
        assert.equal(source.slice(...styleRange), css);
    }
});

test("Marp directives and ordinary comments stay outside the layout grammar", () => {
    for (const line of [
        "<!-- class: normal -->",
        "<!-- _class: title -->",
        '<!-- style: "section {color:red}" -->',
        "<!-- div in the demo -->",
        "<!-- column notes -->",
        '<!-- class="x" --> other',
        "    <!-- div -->",
        '<!-- class="x" --> <!-- /div -->',
    ]) {
        assert.equal(layoutMarker(line), undefined, line);
    }
});

test("malformed, duplicate and unrelated attributes fail instead of reaching HTML", () => {
    for (const value of [
        "class=x",
        'class=""',
        'class="x" style="color"',
        'class="x" class="y"',
        'class="x"style="color:red"',
        'div onclick="bad()"',
        'style="@import url(bad)"',
        'style="--marpagent-column-tracks: none"',
    ]) {
        const source = layoutMarker("<!-- " + value + " -->");
        assert.ok(source);
        assert.throws(() => parseLayoutMarker(source), Error, value);
    }
});
