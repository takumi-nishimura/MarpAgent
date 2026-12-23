const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { unzipSync } = require("fflate");
const { chromium } = require("playwright");

const cli = path.resolve(__dirname, "../../bin/marpx.js");
const image = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCakAAAAASUVORK5CYII=",
    "base64",
);
const privateText = "VAULT-PRIVATE-CALLOUT-6541";
const privateMetadata = "VAULT-PRIVATE-METADATA-9653";
const privateComment = "VAULT-PRIVATE-COMMENT-5573";

function fixture(t) {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "vault-cli-test-"));
    t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));

    const vault = "研究 Vault";
    const deck = path.join(vault, "発表", "日本語 原稿.md");
    const assets = path.join(cwd, vault, "図");
    const attachment = path.join(assets, "添付 図.png");
    const temporary = path.join(cwd, "tmp");
    fs.mkdirSync(path.join(cwd, path.dirname(deck)), { recursive: true });
    fs.mkdirSync(assets, { recursive: true });
    fs.mkdirSync(temporary);
    fs.mkdirSync(path.join(cwd, vault, ".obsidian"));
    fs.writeFileSync(path.join(cwd, vault, ".obsidian", "options.json"), "{}");
    fs.writeFileSync(attachment, image);
    fs.writeFileSync(path.join(assets, "未使用.png"), image);
    const markdown = [
        "---",
        "marp: true",
        "theme: default",
        "paginate: true",
        "image: ../図/添付 図.png",
        `tags: [${privateMetadata}]`,
        "---",
        "",
        "# Visible first",
        "",
        "![[図/添付 図.png|120]]",
        "",
        "> [!internal]-",
        `> ${privateText}`,
        "> ![[Do not resolve.png]]",
        "",
        `<!-- ${privateComment} -->`,
        "",
        "---",
        "",
        "# Visible second",
        "",
    ].join("\n");
    fs.writeFileSync(path.join(cwd, deck), markdown);

    const args = [cli, "--vault", vault, deck];
    const env = {
        ...process.env,
        TMPDIR: temporary,
        MARP_AGENT_NO_OPEN: "1",
        MARP_AGENT_BIND_ADDRESS: "127.0.0.1",
    };
    return {
        cwd,
        vault,
        deck,
        temporary,
        attachment,
        markdown,
        run: (...flags) =>
            spawnSync(process.execPath, [...args, ...flags], {
                cwd,
                env,
                encoding: "utf8",
                timeout: 30000,
            }),
        spawn: (...flags) =>
            spawn(process.execPath, [...args, ...flags], {
                cwd,
                env,
                stdio: ["ignore", "pipe", "pipe"],
            }),
    };
}

function successful(result) {
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
}

function assertPublic(html) {
    assert.match(html, /Visible first/);
    assert.match(html, /Visible second/);
    for (const value of [
        privateText,
        privateMetadata,
        privateComment,
        "未使用.png",
        "研究 Vault",
    ])
        assert.ok(!html.includes(value), `artifact disclosed ${value}`);
}

test("Vault slide maps, standalone HTML and ZIP share the same original and isolate resources", (t) => {
    const f = fixture(t);
    const reading = f.run("--reading-map", "--format", "json");
    successful(reading);
    assertPublic(reading.stdout);
    assert.equal(JSON.parse(reading.stdout)[0].images.length, 1);
    const map = f.run("--slide-map", "--format", "json");
    successful(map);
    assert.deepEqual(
        JSON.parse(map.stdout).map(({ page, line }) => [page, line]),
        [
            [1, 8],
            [2, 20],
        ],
    );

    successful(f.run("--html"));
    const html = fs.readFileSync(path.join(f.cwd, "日本語 原稿.html"), "utf8");
    assertPublic(html);
    assert.ok(
        html.includes(`data:image/png;base64,${image.toString("base64")}`),
    );
    assert.ok(!html.includes("assets/vault/"));

    const zip = f.run("--zip", "--strict-offline");
    successful(zip);
    const entries = unzipSync(
        fs.readFileSync(path.join(f.cwd, "日本語 原稿.zip")),
    );
    const bundledImages = Object.keys(entries).filter((name) =>
        name.endsWith(".png"),
    );
    assert.equal(bundledImages.length, 1);
    assert.deepEqual(Buffer.from(entries[bundledImages[0]]), image);
    assertPublic(Buffer.from(entries["index.html"]).toString());
    const manifest = Buffer.from(entries["manifest.json"]).toString();
    assert.ok(!manifest.includes(f.cwd));
    assert.ok(!manifest.includes("添付 図.png"));
    assert.ok(!Object.keys(entries).some((name) => /\.md$/.test(name)));
    assert.equal(fs.readFileSync(path.join(f.cwd, f.deck), "utf8"), f.markdown);
    assert.deepEqual(fs.readdirSync(f.temporary), []);
});

test("Vault CLI rejects unsafe combinations and unresolved inputs without writing", (t) => {
    const f = fixture(t);
    const link = path.join(f.cwd, "vault-alias");
    fs.symlinkSync(path.join(f.cwd, f.vault), link, "junction");
    for (const [flags, diagnostic] of [
        [["-v", "--autofix", "--dry-run"], /autofix is unavailable/],
        [["--zip", "--bundle-root", "."], /bundle-root cannot be combined/],
        [
            ["--html", "--output", path.join(link, "inside.html")],
            /outside the Vault/,
        ],
        [
            ["-v", "--report-dir", path.join(link, "report")],
            /outside the Vault/,
        ],
        [["--pdf", "second.md"], /single Markdown file/],
    ]) {
        const result = f.run(...flags);
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, diagnostic);
    }
    const changed = f.markdown.replace("![[図/添付 図.png", "![[図/不存在.png");
    fs.writeFileSync(path.join(f.cwd, f.deck), changed);
    const failure = f.run("--html");
    assert.equal(failure.status, 1);
    assert.match(failure.stderr, /line 11/);
    assert.ok(!fs.existsSync(path.join(f.cwd, "日本語 原稿.html")));
    assert.ok(!fs.existsSync(path.join(link, "inside.html")));
    assert.equal(fs.readFileSync(path.join(f.cwd, f.deck), "utf8"), changed);
    assert.deepEqual(fs.readdirSync(f.temporary), []);
});

async function previewUrl(child) {
    let output = "";
    const append = (chunk) => {
        output += chunk;
    };
    child.stderr.on("data", append);
    try {
        return await new Promise((resolve, reject) => {
            const timeout = setTimeout(
                () => finish(new Error(output || "Preview timed out.")),
                15000,
            );
            const fail = (code, signal) =>
                finish(
                    new Error(`Preview exited (${code ?? signal}). ${output}`),
                );
            const read = (chunk) => {
                append(chunk);
                const url = /\[preview:vault\] Opened (http:\/\/[^\s]+)/.exec(
                    output,
                )?.[1];
                if (url) finish(null, url);
            };
            function finish(error, url) {
                clearTimeout(timeout);
                child.stdout.off("data", read);
                child.off("exit", fail);
                if (error) reject(error);
                else resolve(url);
            }
            child.stdout.on("data", read);
            child.once("exit", fail);
        });
    } finally {
        child.stderr.off("data", append);
        child.stdout.resume();
        child.stderr.resume();
    }
}

async function poll(assertion) {
    const deadline = Date.now() + 10000;
    for (;;) {
        try {
            await assertion();
            return;
        } catch (error) {
            if (Date.now() >= deadline) throw error;
            await new Promise((resolve) => setTimeout(resolve, 150));
        }
    }
}

for (const [name, flags] of [
    ["live", ["2"]],
    ["single-shot", ["--preview"]],
    ["overview", ["--overview", "2"]],
]) {
    test(`Vault ${name} preview exposes rendered content and an exact asset allowlist`, async (t) => {
        const f = fixture(t);
        const child = f.spawn(...flags);
        const closed = once(child, "close");
        t.after(async () => {
            child.kill("SIGTERM");
            await closed;
        });
        const url = new URL(await previewUrl(child));
        assert.equal(url.hostname, "127.0.0.1");
        if (name === "live") assert.equal(url.hash, "#2");
        if (name === "overview")
            assert.equal(url.searchParams.get("slide"), "2");
        const html = await (await fetch(url)).text();
        assert.match(html, /Visible first/);
        assert.ok(!html.includes(privateText));
        assert.ok(!html.includes(privateMetadata));

        const asset = html.match(
            /(?:src|href)="(assets\/vault\/[^"]+\.png)"/,
        )?.[1];
        assert.ok(asset);
        const media = await fetch(new URL(asset, url), {
            headers: { Range: "bytes=0-7" },
        });
        assert.equal(media.status, 206);
        assert.deepEqual(
            Buffer.from(await media.arrayBuffer()),
            image.subarray(0, 8),
        );
        for (const file of [
            "/slide.md",
            "/.render.html",
            "/assets/vault/",
            "/.obsidian/options.json",
            `/${encodeURI(f.deck)}`,
            "/%E5%9B%B3/%E6%9C%AA%E4%BD%BF%E7%94%A8.png",
        ]) {
            assert.equal((await fetch(new URL(file, url))).status, 404, file);
        }

        if (name !== "single-shot") {
            const deckPath = path.join(f.cwd, f.deck);
            let browser;
            let page;
            if (name === "live") {
                browser = await chromium.launch();
                t.after(() => browser.close());
                page = await browser.newPage();
                await page.goto(url.href);
                await page
                    .getByRole("heading", { name: "Visible second" })
                    .waitFor({ timeout: 5000 });
            }
            fs.writeFileSync(
                deckPath + ".tmp",
                f.markdown.replace("Visible second", "Live edit"),
            );
            fs.renameSync(deckPath + ".tmp", deckPath);
            await poll(async () =>
                assert.match(await (await fetch(url)).text(), /Live edit/),
            );
            await page
                ?.getByRole("heading", { name: "Live edit" })
                .waitFor({ timeout: 5000 });
            const version = new URL("/__marp_agent__/meta", url);
            const before = await (await fetch(version)).json();
            const changed = Buffer.concat([
                image,
                Buffer.from("test-replacement"),
            ]);
            fs.writeFileSync(f.attachment, changed);
            await poll(async () =>
                assert.notEqual(
                    (await (await fetch(version)).json()).token,
                    before.token,
                ),
            );
            assert.deepEqual(
                Buffer.from(
                    await (await fetch(new URL(asset, url))).arrayBuffer(),
                ),
                changed,
            );
        }
        child.kill("SIGTERM");
        assert.equal((await closed)[0], 143);
        assert.deepEqual(fs.readdirSync(f.temporary), []);
    });
}

test("Vault strict validation, PDF, PPTX, images and screenshot use the staged media", (t) => {
    const f = fixture(t);
    const validation = f.run(
        "-v",
        "--strict",
        "--format",
        "json",
        "--report-dir",
        "report",
    );
    successful(validation);
    const result = JSON.parse(validation.stdout);
    assert.equal(result.visualCheck.status, "measured");
    assert.equal(result.deckPath, path.join(f.cwd, f.deck));
    assert.equal(result.slideCount, 2);
    assert.equal(
        JSON.parse(
            fs.readFileSync(path.join(f.cwd, "report/report.json"), "utf8"),
        ).deckPath,
        result.deckPath,
    );
    assert.ok(
        !result.findings.some(({ ruleId }) => ruleId === "missing-asset"),
    );

    successful(f.run("--pdf", "--output", "export/talk.pdf"));
    const pdf = fs.readFileSync(path.join(f.cwd, "export/talk.pdf"));
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    assert.match(pdf.toString("latin1"), /\/Subtype \/Image/);

    successful(f.run("--pptx", "--output", "export/talk.pptx"));
    const pptx = unzipSync(
        fs.readFileSync(path.join(f.cwd, "export/talk.pptx")),
    );
    assert.ok(
        Object.keys(pptx).some(
            (entry) => entry.startsWith("ppt/media/") && entry.endsWith(".png"),
        ),
    );

    successful(f.run("--images", "png", "--output", "export/frame.png"));
    successful(f.run("--screenshot", "2", "--output", "export/screenshot.png"));
    const rendered = f.run("--screenshot", "rendered:2");
    successful(rendered);
    assert.equal(
        rendered.stdout.trim(),
        path.join(f.temporary, "marpx-screenshot-日本語 原稿-r2.png"),
    );
    assert.deepEqual(
        fs.readFileSync(rendered.stdout.trim()),
        fs.readFileSync(path.join(f.cwd, "export/screenshot.png")),
    );
    fs.unlinkSync(rendered.stdout.trim());
    for (const file of ["frame.001.png", "frame.002.png", "screenshot.png"]) {
        assert.deepEqual(
            fs.readFileSync(path.join(f.cwd, "export", file)).subarray(0, 8),
            image.subarray(0, 8),
        );
    }
    assert.equal(fs.readFileSync(path.join(f.cwd, f.deck), "utf8"), f.markdown);
    assert.deepEqual(fs.readdirSync(f.temporary), []);
});

test("Vault exports inline a background referenced only by a block attribute", (t) => {
    const f = fixture(t);
    const source = f.markdown.replace("image: ../図/添付 図.png\n", "").replace(
        "![[図/添付 図.png|120]]",
        `<!-- div class="box" style="background-image: url('../図/添付 図.png');" -->

<!-- class="text-xl3" -->

12.25

<!-- /div -->`,
    );
    fs.writeFileSync(path.join(f.cwd, f.deck), source);
    successful(f.run("--html"));
    const html = fs.readFileSync(path.join(f.cwd, "日本語 原稿.html"), "utf8");
    assertPublic(html);
    assert.match(html, /<p [^>]*class="text-xl3"[^>]*>12\.25/);
    assert.match(
        html,
        /<div [^>]*background-image: ?url\([^>]*data:image\/png;base64,/,
    );
    assert.ok(!html.includes("assets/vault/"));
    assert.equal(fs.readFileSync(path.join(f.cwd, f.deck), "utf8"), source);
});
