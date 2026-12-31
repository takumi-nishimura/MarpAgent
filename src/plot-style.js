const { parseDocument } = require("yaml");
const { getFrontmatterBlock } = require("./canvas-size");

const palettes = {
    deep: [
        "#4c72b0", "#dd8452", "#55a868", "#c44e52", "#8172b3",
        "#937860", "#da8bc3", "#8c8c8c", "#ccb974", "#64b5cd",
    ],
    colorblind: [
        "#0173b2", "#de8f05", "#029e73", "#d55e00", "#cc78bc",
        "#ca9161", "#fbafe4", "#949494", "#ece133", "#56b4e9",
    ],
};

function plotStyle(markdown) {
    const source = getFrontmatterBlock(markdown);
    const doc = parseDocument(source, { schema: "failsafe" });
    const style = doc.has("plotStyle") ? doc.get("plotStyle") : "whitegrid";
    const palette = doc.has("plotPalette") ? doc.get("plotPalette") : "deep";
    if (!["whitegrid", "white"].includes(style))
        throw new Error("Invalid plotStyle. Expected whitegrid or white.");
    if (typeof palette !== "string" || !Object.hasOwn(palettes, palette))
        throw new Error("Invalid plotPalette. Expected deep or colorblind.");
    return { grid: style === "whitegrid", category: palettes[palette] };
}

module.exports = { plotStyle };
