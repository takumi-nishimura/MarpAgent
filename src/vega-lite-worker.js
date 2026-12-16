const blockedKeys = new Set([
    "__proto__",
    "constructor",
    "prototype",
    "url",
    "href",
    "expr",
    "labelExpr",
    "test",
    "calculate",
    "signal",
    "params",
    "selection",
    "datasets",
    "config",
    "usermeta",
]);
const marks = new Set([
    "arc",
    "area",
    "bar",
    "boxplot",
    "circle",
    "errorband",
    "errorbar",
    "geoshape",
    "line",
    "point",
    "rect",
    "rule",
    "square",
    "text",
    "tick",
    "trail",
]);

function reject(detail) {
    throw new Error(`サポート対象外の Vega-Lite 仕様です．${detail}`);
}

function validate(value, depth = 0, inline = false) {
    if (depth > 40) reject("JSON の階層が深すぎます．");
    if (value === null || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
        if (["__proto__", "constructor", "prototype"].includes(key))
            reject(`予約済みのキー ${key}．`);
        if (!inline) {
            if (
                blockedKeys.has(key) ||
                (key === "filter" && typeof child === "string")
            )
                reject(`キー ${key}．`);
            if (
                key === "mark" &&
                !marks.has(typeof child === "string" ? child : child?.type)
            )
                reject("未対応のマーク．");
            if (key === "data") {
                if (
                    !Array.isArray(child?.values) ||
                    Object.keys(child).some((item) => item !== "values")
                )
                    reject("データは data.values の配列で指定してください．");
                validate(child.values, depth + 1, true);
                continue;
            }
        }
        validate(child, depth + 1, inline);
    }
}

const font = "Noto Sans JP, Hiragino Kaku Gothic ProN, Meiryo, sans-serif";
const config = {
    background: "transparent",
    view: {
        continuousWidth: 620,
        continuousHeight: 320,
        discreteWidth: 620,
        discreteHeight: 320,
        stroke: null,
    },
    font,
    axis: {
        labelFont: font,
        titleFont: font,
        labelFontSize: 18,
        titleFontSize: 20,
    },
    legend: {
        labelFont: font,
        titleFont: font,
        labelFontSize: 18,
        titleFontSize: 20,
    },
    header: {
        labelFont: font,
        titleFont: font,
        labelFontSize: 18,
        titleFontSize: 20,
    },
    title: { font, fontSize: 24, subtitleFont: font, subtitleFontSize: 18 },
    text: { font, fontSize: 18 },
    range: {
        category: [
            "#3562a6",
            "#be5b25",
            "#338272",
            "#8a5894",
            "#857123",
            "#b4465b",
        ],
    },
};

async function main() {
    process.stdin.setEncoding("utf8");
    let source = "";
    for await (const chunk of process.stdin) source += chunk;
    const spec = JSON.parse(source);
    if (!spec || Array.isArray(spec) || typeof spec !== "object")
        reject("JSON オブジェクトが必要です．");
    validate(spec);
    const [{ compile }, vega, { expressionInterpreter }] = await Promise.all([
        import("vega-lite"),
        import("vega"),
        import("vega-interpreter"),
    ]);
    const logger = vega.logger(vega.Warn, (_, args) => {
        throw new Error(args.map(String).join(" "));
    });
    const { spec: compiled } = compile(spec, { config, logger });
    let blockedLoad = false;
    const deny = async () => {
        blockedLoad = true;
        throw new Error("外部リソースの読み込みには対応していません．");
    };
    const view = new vega.View(vega.parse(compiled, undefined, { ast: true }), {
        renderer: "none",
        expr: expressionInterpreter,
        loader: { load: deny, sanitize: deny },
        logger,
    });
    try {
        const svg = await view.toSVG();
        if (blockedLoad)
            throw new Error("外部リソースの読み込みが拒否されました．");
        process.stdout.write(svg);
    } finally {
        view.finalize();
    }
}

main().catch((error) => {
    process.stderr.write(String(error.message || error));
    process.exitCode = 1;
});
