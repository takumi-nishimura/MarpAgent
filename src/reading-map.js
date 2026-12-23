const { parseDocument, DomUtils } = require("htmlparser2");
const { parseMappedSlides, renderedSlides } = require("./slide-map");

function isHidden(node) {
    return (
        node.attribs?.hidden !== undefined ||
        node.attribs?.["aria-hidden"] === "true"
    );
}

function readingText(node) {
    if (node.type === "text") return node.data;
    if (isHidden(node) || ["script", "style", "template"].includes(node.name))
        return "";
    if (node.name === "br") return " ";
    if (node.name === "img") return node.attribs.alt ?? "";

    // Preserve the expression once in both supported math renderers.
    if (node.name === "mjx-container") {
        const math = DomUtils.findOne(
            (el) => el.attribs["data-mml-node"] === "math",
            node.children,
        );
        if (math?.attribs["data-latex"] !== undefined)
            return math.attribs["data-latex"];
    }
    if (node.attribs?.class?.split(/\s+/).includes("katex")) {
        const tex = DomUtils.findOne(
            (el) =>
                el.name === "annotation" &&
                el.attribs.encoding === "application/x-tex",
            node.children,
        );
        if (tex) return DomUtils.textContent(tex);
    }
    return (node.children ?? []).map(readingText).join("");
}

function label(node) {
    return readingText(node).replace(/\s+/g, " ").trim();
}

function readSlide(html) {
    const document = parseDocument(html);
    const images = [];
    let heading = null;

    function visit(node, figure, frame) {
        if (
            isHidden(node) ||
            ["script", "style", "template", "svg", "mjx-container"].includes(
                node.name,
            )
        )
            return;
        if (heading === null && /^h[1-6]$/.test(node.name))
            heading = label(node);
        if (node.name === "figure") figure = node;
        if (node.name === "header" || node.name === "footer") frame = true;
        if (
            node.name === "img" &&
            !frame &&
            node.attribs["data-marp-twemoji"] === undefined &&
            !["presentation", "none"].includes(node.attribs.role)
        ) {
            const caption = figure?.children.find(
                (child) => child.name === "figcaption" && !isHidden(child),
            );
            images.push({
                src: node.attribs.src ?? null,
                alt: node.attribs.alt ?? null,
                figcaption: caption ? label(caption) : null,
            });
        }
        for (const child of node.children ?? []) visit(child, figure, frame);
    }
    visit(document, null, false);
    return { heading, images };
}

function buildReadingMap(markdown, options = {}) {
    const { slideMap, md, tokens, env } = parseMappedSlides(markdown, options);
    const visible = renderedSlides(slideMap);
    const rows = [];
    let start;
    for (const [index, token] of tokens.entries()) {
        if (token.type === "marpit_slide_open") start = index + 1;
        if (token.type === "marpit_slide_close") {
            const html = md.renderer.render(
                tokens.slice(start, index),
                md.options,
                env,
            );
            const { raw, ...identity } = visible[rows.length];
            rows.push({ ...identity, ...readSlide(html) });
        }
    }
    return rows;
}

function formatReadingMap(rows) {
    return rows
        .map(({ slide, renderedSlide, page, line, endLine, heading, images }) =>
            [
                `Slide ${slide} (rendered ${renderedSlide}, page ${page ?? "-"}, lines ${line}-${endLine})  ${heading ?? "-"}`,
                ...images.map(
                    ({ src, alt, figcaption }) =>
                        `  ${src ?? "(missing src)"}  alt=${JSON.stringify(alt)}  figcaption=${JSON.stringify(figcaption)}`,
                ),
            ].join("\n"),
        )
        .join("\n");
}

module.exports = { buildReadingMap, formatReadingMap };
