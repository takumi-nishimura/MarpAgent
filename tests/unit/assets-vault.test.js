const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { resolveVaultAsset } = require("../../src/vault-input");

const cli = path.resolve(__dirname, "../../bin/marpx.js");

function write(file, content) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
}

function fixture(t) {
    const vault = fs.mkdtempSync(path.join(os.tmpdir(), "assets-vault-"));
    t.after(() => fs.rmSync(vault, { recursive: true, force: true }));

    write(
        path.join(vault, "10_Literature/attachments/Paper/figure one.svg"),
        '<svg viewBox="0 0 20 10"/>',
    );
    write(
        path.join(vault, "10_Literature/attachments/Paper/figure two.svg"),
        '<svg viewBox="0 0 30 10"/>',
    );
    write(
        path.join(vault, "20_Research/project/assets/local diagram.svg"),
        '<svg viewBox="0 0 40 10"/>',
    );
    write(
        path.join(vault, "30_Projects/alpha/attachments/slides.pdf"),
        "%PDF-1.4\n",
    );

    write(
        path.join(vault, "10_Literature/notes/@Paper2026.md"),
        [
            "# Literature Review",
            "",
            "The size control result is important.",
            "",
            "![[figure one.svg]]",
            "This sentence follows the figure.",
            "| table |",
            "| --- |",
            "| ![[figure one.svg\\|180]] |",
            "",
        ].join("\n"),
    );
    write(
        path.join(vault, "20_Research/project/talk.md"),
        [
            "---",
            "marp: true",
            "style: |",
            '  section { background: url("assets/local diagram.svg"); }',
            'image: "../../10_Literature/attachments/Paper/figure%20two.svg"',
            "---",
            "",
            "# Experiment",
            "",
            "![Local](assets/local%20diagram.svg)",
            "![[10_Literature/attachments/Paper/figure one.svg]]",
            '<img src="10_Literature/attachments/Paper/figure%20two.svg">',
            '<img srcset="10_Literature/attachments/Paper/figure%20two.svg 1x, https://example.org/remote.png 2x">',
            "[two]: 10_Literature/attachments/Paper/figure%20two.svg",
            "",
        ].join("\n"),
    );

    const run = (...args) =>
        spawnSync(
            process.execPath,
            [cli, "assets", ...args, "--vault", vault],
            {
                encoding: "utf8",
                timeout: 30000,
            },
        );
    return { vault, run };
}

function snapshotTree(root) {
    const result = [];
    function walk(directory) {
        for (const entry of fs.readdirSync(directory, {
            withFileTypes: true,
        })) {
            const file = path.join(directory, entry.name);
            const relative = path
                .relative(root, file)
                .split(path.sep)
                .join("/");
            if (entry.isSymbolicLink()) {
                result.push(["link", relative, fs.readlinkSync(file)]);
            } else if (entry.isDirectory()) {
                result.push(["dir", relative]);
                walk(file);
            } else if (entry.isFile()) {
                const bytes = fs.readFileSync(file);
                result.push([
                    "file",
                    relative,
                    bytes.length,
                    crypto.createHash("sha256").update(bytes).digest("hex"),
                ]);
            }
        }
    }
    walk(root);
    return result.sort((a, b) => a[1].localeCompare(b[1]));
}

test("vault list discovers arbitrary Markdown, Marp sources, headings, context, and reusable links", (t) => {
    const f = fixture(t);
    const result = f.run("list", "--format", "json");
    assert.equal(result.status, 0, result.stderr);
    const catalog = JSON.parse(result.stdout);
    assert.deepEqual(catalog.scanRoots, [
        "10_Literature",
        "20_Research",
        "30_Projects",
    ]);
    assert.deepEqual(
        catalog.assets.map((asset) => asset.path),
        [
            "10_Literature/attachments/Paper/figure one.svg",
            "10_Literature/attachments/Paper/figure two.svg",
            "20_Research/project/assets/local diagram.svg",
            "30_Projects/alpha/attachments/slides.pdf",
        ],
    );
    const figure = catalog.assets[0];
    assert.equal(
        figure.obsidianLink,
        "![[10_Literature/attachments/Paper/figure one.svg]]",
    );
    assert.equal(figure.dimensions.width, 20);
    assert.equal(figure.references.length, 3);
    const noteUse = figure.references.find(
        (reference) =>
            reference.origin.file === "10_Literature/notes/@Paper2026.md",
    );
    assert.equal(noteUse.origin.heading, "Literature Review");
    assert.match(noteUse.origin.context, /size control result/);
    assert.match(noteUse.origin.context, /follows the figure/);
    assert.equal(noteUse.origin.syntax, "wikilink");

    const diagram = catalog.assets.find((asset) =>
        asset.path.includes("local diagram"),
    );
    assert.equal(diagram.references.length, 2);
    assert.ok(
        diagram.references.some(
            (reference) =>
                reference.origin.scope === "frontmatter" &&
                reference.origin.syntax === "css",
        ),
    );
    assert.ok(
        diagram.references.some(
            (reference) =>
                reference.origin.syntax === "markdown" &&
                reference.target === "assets/local diagram.svg",
        ),
    );
    const figureTwo = catalog.assets.find((asset) =>
        asset.path.includes("figure two"),
    );
    assert.equal(figureTwo.references.length, 4);
    assert.ok(
        figureTwo.references.some(
            (reference) =>
                reference.origin.scope === "frontmatter" &&
                reference.origin.syntax === "yaml",
        ),
    );
    assert.ok(
        figureTwo.references.some((reference) =>
            reference.origin.lineText.startsWith("[two]:"),
        ),
    );

    const doctor = f.run("doctor", "--format", "json");
    assert.equal(doctor.status, 0, doctor.stderr);
    assert.equal(JSON.parse(doctor.stdout).diagnostics.length, 0);
});

test("vault search matches image names, surrounding context, and headings; uses filters one reusable asset", (t) => {
    const f = fixture(t);
    for (const [query, expected] of [
        ["figure two", "figure two.svg"],
        ["size control", "figure one.svg"],
        ["Literature Review", "figure one.svg"],
    ]) {
        const result = f.run("search", query, "--format", "json");
        assert.equal(result.status, 0, `${query}: ${result.stderr}`);
        const assets = JSON.parse(result.stdout).assets;
        assert.equal(assets.length, 1, query);
        assert.match(
            assets[0].path,
            new RegExp(expected.replace(/[.]/g, "\\$&")),
        );
    }

    const exact = f.run(
        "list",
        "--uses",
        "10_Literature/attachments/Paper/figure one.svg",
        "--format",
        "json",
    );
    assert.equal(exact.status, 0, exact.stderr);
    assert.equal(JSON.parse(exact.stdout).assets.length, 1);
    const basename = f.run(
        "list",
        "--uses",
        "figure one.svg",
        "--format",
        "json",
    );
    assert.equal(basename.status, 0, basename.stderr);
    assert.equal(
        JSON.parse(basename.stdout).assets[0].path,
        "10_Literature/attachments/Paper/figure one.svg",
    );

    const source = path.join(f.vault, "20_Research/project/talk.md");
    const usedBy = f.run("list", "--used-by", source, "--format", "json");
    assert.equal(usedBy.status, 0, usedBy.stderr);
    assert.deepEqual(
        JSON.parse(usedBy.stdout)
            .assets.map((asset) => path.posix.basename(asset.path))
            .sort(),
        ["figure one.svg", "figure two.svg", "local diagram.svg"],
    );

    const text = f.run("search", "size control");
    assert.equal(text.status, 0, text.stderr);
    assert.match(
        text.stdout,
        /reusable: !\[\[10_Literature\/attachments\/Paper\/figure one\.svg\]\]/,
    );
    assert.match(text.stdout, /Literature Review/);
});

test("vault discovery excludes hidden, private, sensitive, ignored, and system paths without following symlinks", (t) => {
    const f = fixture(t);
    write(path.join(f.vault, ".gitignore"), "ignored.png\nignored-dir/\n");
    for (const relative of [
        "10_Literature/.hidden/hidden.png",
        "10_Literature/private/private.png",
        "10_Literature/secrets/credential.png",
        "10_Literature/ignored.png",
        "10_Literature/ignored-dir/nested.png",
        "99_System/system.png",
    ])
        write(path.join(f.vault, relative), "not cataloged");
    write(
        path.join(f.vault, "10_Literature/notes/leak.md"),
        "# Leak check\n\n![](private/private.png)\n![](.hidden/hidden.png)\n![](../ignored.png)\n",
    );
    fs.symlinkSync(
        "figure one.svg",
        path.join(f.vault, "10_Literature/attachments/Paper/linked.svg"),
    );

    const list = f.run("list", "--format", "json");
    assert.equal(list.status, 0, list.stderr);
    const catalog = JSON.parse(list.stdout);
    assert.deepEqual(
        catalog.assets.map((asset) => asset.path),
        [
            "10_Literature/attachments/Paper/figure one.svg",
            "10_Literature/attachments/Paper/figure two.svg",
            "20_Research/project/assets/local diagram.svg",
            "30_Projects/alpha/attachments/slides.pdf",
        ],
    );
    assert.equal(catalog.excluded.symlinks, 1);
    assert.ok(catalog.excluded.paths >= 5);
    assert.ok(
        catalog.diagnostics.some((item) => item.code === "symlink-skipped"),
    );
    assert.equal(
        catalog.diagnostics.filter((item) => item.code === "excluded-reference")
            .length,
        3,
    );
    assert.doesNotMatch(list.stdout, /private\.png|hidden\.png|ignored\.png/);
    assert.equal(
        fs
            .lstatSync(
                path.join(
                    f.vault,
                    "10_Literature/attachments/Paper/linked.svg",
                ),
            )
            .isSymbolicLink(),
        true,
    );

    const doctor = f.run("doctor", "--format", "json");
    assert.equal(doctor.status, 1);
    assert.ok(
        JSON.parse(doctor.stdout).diagnostics.some(
            (item) => item.code === "symlink-skipped",
        ),
    );
});

test("vault doctor reports missing and ambiguous attachment references with source context", (t) => {
    const f = fixture(t);
    write(path.join(f.vault, "20_Research/ambiguous/a/dup.png"), "a");
    write(path.join(f.vault, "20_Research/ambiguous/b/dup.png"), "b");
    write(
        path.join(f.vault, "20_Research/project/problems.md"),
        "# Problems\n\n![[dup.png]]\n\n![missing](not-there.png)\n",
    );
    const result = f.run("doctor", "--format", "json");
    assert.equal(result.status, 1, result.stderr);
    const catalog = JSON.parse(result.stdout);
    const codes = catalog.diagnostics.map((item) => item.code);
    assert.ok(codes.includes("ambiguous-reference"));
    assert.ok(codes.includes("missing-reference"));
    const ambiguous = catalog.diagnostics.find(
        (item) => item.code === "ambiguous-reference",
    );
    assert.equal(ambiguous.path, "20_Research/project/problems.md");
    assert.equal(ambiguous.heading, "Problems");
    assert.deepEqual(ambiguous.candidates, [
        "20_Research/ambiguous/a/dup.png",
        "20_Research/ambiguous/b/dup.png",
    ]);
    assert.match(result.stdout, /vault-relative path/);
});

test("vault preview is the only write and stays in the temporary directory", (t) => {
    const f = fixture(t);
    const before = snapshotTree(f.vault);
    const result = f.run("list", "--preview", "--format", "json");
    assert.equal(result.status, 0, result.stderr);
    const catalog = JSON.parse(result.stdout);
    const preview = catalog.previewPath;
    t.after(() =>
        fs.rmSync(path.dirname(preview), { recursive: true, force: true }),
    );
    assert.equal(path.isAbsolute(preview), true);
    assert.equal(
        preview.startsWith(`${os.tmpdir()}${path.sep}`) ||
            preview.startsWith(`${fs.realpathSync(os.tmpdir())}${path.sep}`),
        true,
    );
    assert.equal(preview.startsWith(f.vault), false);
    const html = fs.readFileSync(preview, "utf8");
    assert.match(
        html,
        /!\[\[10_Literature\/attachments\/Paper\/figure one\.svg\]\]/,
    );
    assert.match(html, /<img/);
    assert.deepEqual(snapshotTree(f.vault), before);
});

test("reported Obsidian links resolve through the Vault input contract", (t) => {
    const f = fixture(t);
    write(
        path.join(f.vault, "10_Literature/attachments/Paper/encoded #?.svg"),
        '<svg viewBox="0 0 5 5"/>',
    );
    const result = f.run("list", "--format", "json");
    assert.equal(result.status, 0, result.stderr);
    const catalog = JSON.parse(result.stdout);
    const source = path.join(f.vault, "20_Research/project/talk.md");
    for (const name of ["figure one.svg", "encoded #?.svg"]) {
        const asset = catalog.assets.find((entry) => entry.path.endsWith(name));
        assert.ok(asset, name);
        assert.equal(
            resolveVaultAsset({
                root: f.vault,
                source,
                reference: asset.obsidianLink,
            }),
            fs.realpathSync.native(path.join(f.vault, asset.path)),
        );
    }
    const encoded = catalog.assets.find((entry) =>
        entry.path.endsWith("encoded #?.svg"),
    );
    assert.equal(
        encoded.obsidianLink,
        "![[10_Literature/attachments/Paper/encoded %23%3F.svg]]",
    );
});

test("vault mode rejects mutation-oriented or repository-only options and preserves repo mode", (t) => {
    const f = fixture(t);
    for (const args of [
        ["reuse", "a.svg", "b.svg"],
        ["list", "--include-private"],
        ["list", "--visible-only"],
    ]) {
        const result = f.run(...args);
        assert.equal(result.status, 1, args.join(" "));
    }

    const repo = fs.mkdtempSync(
        path.join(os.tmpdir(), "assets-repo-preserved-"),
    );
    t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
    write(
        path.join(repo, "decks/demo/assets/img/a.svg"),
        '<svg viewBox="0 0 2 2"/>',
    );
    write(
        path.join(repo, "decks/demo/slide.md"),
        "# A\n![](assets/img/a.svg)\n",
    );
    const repoResult = spawnSync(
        process.execPath,
        [cli, "assets", "list", "--repo", repo, "--format", "json"],
        { encoding: "utf8", timeout: 30000 },
    );
    assert.equal(repoResult.status, 0, repoResult.stderr);
    const catalog = JSON.parse(repoResult.stdout);
    assert.equal(catalog.mode, undefined);
    assert.equal(catalog.assets.length, 1);
    assert.equal(catalog.assets[0].path, "decks/demo/assets/img/a.svg");
});
