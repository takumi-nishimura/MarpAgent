const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { registry, loadTheme } = require("../../src/theme-registry");
const { resolveThemes } = require("../../src/theme-comparison");
const { run } = require("../../src/theme-cli");
const { createConfiguredMarp } = require("../../src/slide-map");

function setup(t) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "marpx-registry-"));
    const old = process.env.MARP_AGENT_CONFIG_HOME;
    process.env.MARP_AGENT_CONFIG_HOME = tmp;
    t.after(() => {
        if (old === undefined) delete process.env.MARP_AGENT_CONFIG_HOME;
        else process.env.MARP_AGENT_CONFIG_HOME = old;
        fs.rmSync(tmp, { recursive: true, force: true });
    });
    fs.writeFileSync(
        path.join(tmp, "config.yaml"),
        "themePaths: [local, shared]",
    );
    run(["new", "ocean"]);
    return path.join(tmp, "local/ocean");
}

test("private packages render by name but are never part of all", (t) => {
    const dir = setup(t);
    assert.equal(registry().get("ocean").source, "user");
    assert.ok(!resolveThemes("all").includes("ocean"));
    assert.deepEqual(resolveThemes("lab,ocean"), ["lab", "ocean"]);
    const marp = createConfiguredMarp();
    const md = fs.readFileSync(path.join(dir, "example.md"), "utf8");
    assert.match(marp.render(md).html, /data-theme="ocean"/);
    assert.throws(
        () => marp.render(md.replace("theme: ocean", "theme: unknown-ocean")),
        /Unknown theme/,
    );
    assert.throws(() => run(["new", "ocean"]), /duplicate/);
    assert.throws(() => run(["new", "lab"]), /duplicate/);
    assert.throws(() => run(["new", "../x"]), /Usage/);
});

test("local imports embed images and reject cycles and escaped files", (t) => {
    const dir = setup(t);
    const part = path.join(dir, "masters/normal.css");
    fs.writeFileSync(path.join(dir, "assets/logo.svg"), "<svg/>");
    fs.writeFileSync(part, 'section {background:url("../assets/logo.svg")}');
    assert.match(
        loadTheme("ocean").css,
        /data:image\/svg\+xml;base64,PHN2Zy8\+/,
    );
    fs.writeFileSync(part, '@import "../theme.css";');
    assert.throws(() => loadTheme("ocean"), /Circular/);
    fs.symlinkSync(
        path.join(dir, "../../config.yaml"),
        path.join(dir, "assets/out.png"),
    );
    fs.writeFileSync(part, 'section {background:url("../assets/out.png")}');
    assert.throws(() => loadTheme("ocean"), /Outside theme/);
});

test("duplicate package names do not shadow public themes", (t) => {
    const dir = setup(t);
    fs.renameSync(dir, path.join(dir, "../folio"));
    assert.throws(() => registry(), /duplicate/);
});

test("generated charts use a common palette without changing authored values", (t) => {
    const dir = setup(t);
    const marp = createConfiguredMarp();
    const md =
        fs
            .readFileSync(path.join(dir, "example.md"), "utf8")
            .split("\n---\n")[0] + "\n---\n";
    const spec = {
        data: { values: [{ x: 1, y: 2, k: "A" }] },
        mark: "point",
        encoding: {
            x: { field: "x", type: "quantitative" },
            y: { field: "y", type: "quantitative" },
            color: { field: "k", type: "nominal" },
        },
    };
    const render = () =>
        marp.render(md + "\n```vega-lite\n" + JSON.stringify(spec) + "\n```")
            .html;
    assert.match(render(), /#4c72b0/i);
    spec.encoding.color.scale = { range: ["#010203"] };
    assert.match(render(), /#010203/);
});
