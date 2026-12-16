const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const {
    buildOverviewDocument,
    buildReloadScript,
} = require("./overview-preview");
const { buildOverviewUrl, parseDeckAndPageArgs } = require("./preview-cli");
const {
    getBindAddress,
    isLoopback,
    previewBaseUrls,
} = require("./preview-binding");
const { openBrowser, resolveRequestedSlide } = require("./preview-runtime");
const { prepareVaultStage, vaultMediaType } = require("./vault-stage");
const { inspectVaultAssets } = require("./vault-render");
const {
    createRenderQueue,
    renderDeck,
} = require("../scripts/preview-overview");

const META_PATH = "/__marp_agent__/meta";

function sendAsset(request, response, file) {
    const size = fs.statSync(file).size;
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range || "");
    const partial = Boolean(request.headers.range);
    const start = !partial
        ? 0
        : range?.[1]
          ? Number(range[1])
          : Math.max(0, size - Number(range?.[2]));
    const end =
        partial && range?.[1] && range?.[2]
            ? Math.min(size - 1, Number(range[2]))
            : size - 1;
    if (
        partial &&
        (!range ||
            (!range[1] && !range[2]) ||
            !Number.isSafeInteger(start) ||
            !Number.isSafeInteger(end) ||
            start > end)
    ) {
        response.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
        return;
    }
    const headers = {
        "Accept-Ranges": "bytes",
        "Content-Type": vaultMediaType(file),
        "Content-Length": Math.max(0, end - start + 1),
    };
    if (partial) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    const headOnly = request.method === "HEAD" || !size;
    // Open before returning to the event loop so replacing the preview snapshot
    // cannot remove the file before an in-progress response has opened it.
    const fd = headOnly ? undefined : fs.openSync(file, "r");
    response.writeHead(partial ? 206 : 200, headers);
    if (headOnly) {
        response.end();
    } else {
        const stream = fs.createReadStream(file, { fd, start, end });
        stream.once("error", () => response.destroy());
        response.once("close", () => stream.destroy());
        stream.pipe(response);
    }
}

async function runVaultPreview({
    vault,
    positionals,
    mode,
    repoRoot,
    configPath,
}) {
    const { displayedPage } = parseDeckAndPageArgs(positionals, { repoRoot });
    const bindAddress = getBindAddress();
    if (!isLoopback(bindAddress))
        throw new Error("Vault preview requires a loopback bind address.");

    let current;
    let revision = 0;
    let target;
    let stopping = false;
    let origin;
    const watched = new Set();
    const overview = mode === "overview";

    const queue = createRenderQueue(async () => {
        if (stopping) return;
        let stage;
        try {
            stage = prepareVaultStage({ ...vault, distribution: false });
            inspectVaultAssets(stage, true);
            if (!current)
                target = resolveRequestedSlide(
                    stage.deckPath,
                    configPath,
                    displayedPage,
                    repoRoot,
                );
            const dependencies = new Set([vault.source]);
            for (const { source, real } of stage.assets.values()) {
                dependencies.add(source);
                dependencies.add(real);
            }
            if (mode !== "preview") {
                for (const source of dependencies) {
                    if (!watched.has(source))
                        fs.watchFile(source, { interval: 500 }, requestRender);
                    watched.add(source);
                }
            }
            const outputPath = path.join(stage.directory, ".render.html");
            const rendered = await renderDeck({
                configPath,
                deckPath: stage.deckPath,
                outputPath,
                vault: "preview",
            });
            if (!rendered || stopping) return;
            const html = fs.readFileSync(outputPath, "utf8");
            const token = String(++revision);
            const document = overview
                ? buildOverviewDocument(html, {
                      reloadToken: token,
                      targetSlideId: target?.slideId,
                  })
                : mode === "preview"
                  ? html
                  : html
                        .replace(
                            /<body(?=[\s>])/i,
                            `<body data-reload-token="${token}"`,
                        )
                        .replace(
                            /<\/body>/i,
                            () =>
                                `<script>(() => {${buildReloadScript(META_PATH)}})()</script></body>`,
                        );
            const previous = current;
            current = { stage, document, token };
            stage = undefined;
            previous?.stage.dispose();
            for (const source of watched) {
                if (dependencies.has(source)) continue;
                fs.unwatchFile(source, requestRender);
                watched.delete(source);
            }
        } finally {
            stage?.dispose();
        }
    });
    function requestRender() {
        queue.request();
    }

    const server = http.createServer((request, response) => {
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        response.setHeader("Referrer-Policy", "no-referrer");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
        try {
            if (
                request.headers.host !== origin.host ||
                !["GET", "HEAD"].includes(request.method) ||
                !request.url?.startsWith("/") ||
                request.url.startsWith("//")
            ) {
                response.writeHead(404).end();
                return;
            }
            const url = new URL(request.url, origin);
            if (url.pathname === META_PATH) {
                response.writeHead(200, { "Content-Type": "application/json" });
                response.end(
                    request.method === "HEAD"
                        ? undefined
                        : JSON.stringify({ token: current.token }),
                );
                return;
            }
            if (url.pathname === "/") {
                response.writeHead(200, {
                    "Content-Type": "text/html; charset=utf-8",
                });
                response.end(
                    request.method === "HEAD" ? undefined : current.document,
                );
                return;
            }
            const name = decodeURIComponent(url.pathname.slice(1));
            const file = path.join(current.stage.directory, name);
            if (/[\\:\0]/.test(name) || !current.stage.assets.has(file)) {
                response.writeHead(404).end();
                return;
            }
            sendAsset(request, response, file);
        } catch {
            if (response.headersSent) response.destroy();
            else response.writeHead(404).end();
        }
    });

    function cleanUp() {
        for (const source of watched) fs.unwatchFile(source, requestRender);
        current?.stage.dispose();
    }
    function stop(exitCode) {
        if (stopping) return;
        stopping = true;
        server.close();
        server.closeAllConnections();
        queue.idle().finally(() => {
            cleanUp();
            process.exitCode = exitCode;
        });
    }
    process.once("SIGINT", () => stop(130));
    process.once("SIGTERM", () => stop(143));

    try {
        await queue.request();
        if (stopping) return;
        if (!current)
            throw new Error(
                "Vault preview could not prepare or render the deck.",
            );
        await new Promise((resolve, reject) => {
            server.once("error", reject);
            server.listen(0, bindAddress, resolve);
        });
        const [baseUrl] = previewBaseUrls(bindAddress, server.address().port);
        origin = new URL(baseUrl);
        const url = overview
            ? buildOverviewUrl(baseUrl, target?.slideId)
            : origin.href + (target ? `#${target.renderedSlide}` : "");
        openBrowser(url)?.unref();
        process.stdout.write(`[preview:vault] Opened ${url}\n`);
    } catch (error) {
        stop(1);
        throw error;
    }
}

module.exports = { runVaultPreview };
