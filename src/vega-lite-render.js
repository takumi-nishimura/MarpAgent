const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { prepareVegaLiteSvg } = require("./vega-lite-svg");

const { plotStyle } = require("./plot-style");
const worker = path.join(__dirname, "vega-lite-worker.js");
const modules = path.join(__dirname, "..", "node_modules");

function renderVegaLiteSync(source, salt, style = plotStyle("")) {
    if (Buffer.byteLength(source) > 256 * 1024)
        throw new Error("Vega-Lite の入力が 256 KiB を超えています．");
    const result = spawnSync(
        process.execPath,
        [
            "--permission",
            `--allow-fs-read=${worker}`,
            `--allow-fs-read=${modules}`,
            "--disallow-code-generation-from-strings",
            "--max-old-space-size=128",
            worker,
        ],
        {
            input: source,
            encoding: "utf8",
            timeout: 5000,
            killSignal: "SIGKILL",
            maxBuffer: 2 * 1024 * 1024,
            env: { MARP_CHART_STYLE: JSON.stringify(style) },
            windowsHide: true,
        },
    );
    if (result.error?.code === "ETIMEDOUT")
        throw new Error("Vega-Lite の描画が 5 秒を超えました．");
    if (result.error?.code === "ENOBUFS")
        throw new Error("Vega-Lite の出力が 2 MiB を超えました．");
    if (result.error) throw result.error;
    if (result.status !== 0)
        throw new Error(result.stderr || "Vega-Lite の描画に失敗しました．");
    return prepareVegaLiteSvg(result.stdout, salt);
}

module.exports = { renderVegaLiteSync };
