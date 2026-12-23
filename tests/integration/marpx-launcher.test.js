const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const launcher = path.resolve(__dirname, "../../marpx");

test(
    "the shell launcher resolves Vault arguments from the caller's directory",
    { skip: process.platform === "win32" },
    (t) => {
        const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "marpx-launcher-"));
        t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));

        const vault = "研究 Vault";
        const deck = path.join(vault, "発表", "日本語 原稿.md");
        const asset = "添付 図.svg";
        fs.mkdirSync(path.join(cwd, path.dirname(deck)), { recursive: true });
        fs.writeFileSync(
            path.join(cwd, deck),
            [
                "---",
                "marp: true",
                "theme: default",
                "paginate: true",
                "---",
                "# Launcher fixture",
                "",
                `![[${asset}]]`,
                "",
            ].join("\n"),
        );
        fs.writeFileSync(
            path.join(cwd, vault, asset),
            '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
        );

        function run(...args) {
            const result = spawnSync(launcher, args, {
                cwd,
                encoding: "utf8",
                timeout: 30000,
            });
            assert.equal(
                result.status,
                0,
                result.error?.message ?? result.stderr,
            );
            return result.stdout;
        }

        const output = path.join("output folder", "外部 出力.html");
        run(deck, "--vault", vault, "--html", "--output", output);
        const html = fs.readFileSync(path.join(cwd, output), "utf8");
        assert.match(html, /Launcher fixture/);
        assert.match(html, /data:image\/svg\+xml/);

        const map = JSON.parse(
            run(deck, `--vault=${vault}`, "--slide-map", "--format", "json"),
        );
        assert.deepEqual(
            map.map(({ page }) => page),
            [1],
        );

        for (const args of [["--vault", vault], [`--vault=${vault}`]]) {
            const catalog = JSON.parse(
                run("assets", "list", ...args, "--format", "json"),
            );
            assert.deepEqual(
                catalog.assets.map(({ path: assetPath }) => assetPath),
                [asset],
            );
        }

        const repoMap = JSON.parse(
            run(
                "--slide-map",
                "--format",
                "json",
                "--",
                "fixtures/layout-baselines/slide.md",
            ),
        );
        assert.ok(repoMap.length > 0);
    },
);
