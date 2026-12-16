const { SaxesParser } = require("saxes");
const { createHash } = require("node:crypto");
const { escapeHtml } = require("./d2-diagnostics");

const namespace = "http://www.w3.org/2000/svg";
const elements = new Set(
    "svg g rect path line circle ellipse polygon polyline text tspan defs clipPath linearGradient radialGradient stop title desc".split(
        " ",
    ),
);
const attributes = new Set(
    (
        "version class role aria-label aria-hidden aria-roledescription width height viewBox " +
        "x y x1 y1 x2 y2 cx cy fx fy r rx ry d points transform text-anchor " +
        "font-family font-size font-style font-weight dominant-baseline dy dx " +
        "fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-dasharray " +
        "stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit opacity " +
        "pointer-events display clip-path clip-rule id gradientUnits gradientTransform " +
        "spreadMethod offset stop-color stop-opacity"
    ).split(" "),
);
const paints = new Set(["fill", "stroke", "stop-color", "clip-path"]);

function prepareVegaLiteSvg(source, salt) {
    const prefix = `marpagent-vega-${createHash("sha256").update(String(salt)).digest("hex").slice(0, 20)}-`;
    const parts = [];
    const ids = new Set();
    const references = new Set();
    let depth = 0;
    let root = false;
    const fail = (detail) => {
        throw new Error(`Vega-Lite SVG を拒否しました．${detail}`);
    };
    const parser = new SaxesParser({ xmlns: true });
    parser.on("error", () => fail("不正な XML．"));
    parser.on("doctype", () => fail("DOCTYPE．"));
    parser.on("processinginstruction", () => fail("処理命令．"));
    parser.on("opentag", (tag) => {
        if (tag.uri !== namespace || tag.prefix || !elements.has(tag.local))
            fail(`未対応の SVG 要素 ${tag.name}．`);
        if (depth === 0) {
            const box = tag.attributes.viewBox?.value
                ?.trim()
                .split(/\s+/)
                .map(Number);
            if (
                root ||
                tag.local !== "svg" ||
                box?.length !== 4 ||
                !box.every(Number.isFinite) ||
                box[2] <= 0 ||
                box[3] <= 0 ||
                box[2] > 8192 ||
                box[3] > 8192
            )
                fail("SVG の表示範囲が不正です．");
            root = true;
        } else if (tag.local === "svg") fail("SVG の入れ子．");
        depth++;
        let opening = `<${tag.local}${depth === 1 ? ` xmlns="${namespace}"` : ""}`;
        for (const attr of Object.values(tag.attributes)) {
            const { local, prefix: attrPrefix } = attr;
            let { value } = attr;
            if (depth === 1 && ["xmlns", "xmlns:xlink"].includes(attr.name))
                continue;
            if (attrPrefix || !attributes.has(local))
                fail(`未対応の SVG 属性 ${attr.name}．`);
            if (local === "id") {
                if (!/^[\w-]+$/.test(value) || ids.has(value))
                    fail("重複または不正な ID．");
                ids.add(value);
                value = prefix + value;
            } else if (paints.has(local)) {
                const reference = /^url\(#([\w-]+)\)$/.exec(value);
                if (reference) {
                    references.add(reference[1]);
                    value = `url(#${prefix}${reference[1]})`;
                } else if (
                    !/^(?:#[\da-f]{3,8}|[a-z]+|(?:rgb|rgba|hsl|hsla)\([\d.,+% /-]+\))$/i.test(
                        value,
                    )
                ) {
                    fail(`不正な描画属性 ${local}．`);
                }
            }
            opening += ` ${local}="${escapeHtml(value)}"`;
        }
        parts.push(`${opening}>`);
    });
    parser.on("closetag", (tag) => {
        depth--;
        parts.push(`</${tag.local}>`);
    });
    parser.on("text", (value) => {
        if (depth) parts.push(escapeHtml(value));
    });
    parser.on("cdata", (value) => {
        if (depth) parts.push(escapeHtml(value));
    });
    parser.write(source).close();
    if (!root || [...references].some((id) => !ids.has(id)))
        fail("ルート要素または参照先がありません．");
    return parts.join("");
}

module.exports = { prepareVegaLiteSvg };
