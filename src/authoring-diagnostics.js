const fs = require("node:fs");
const { parseDocument } = require("yaml");
const {
    normalizeMarkdown,
    frontmatterForMarkdown,
} = require("./markdown-input");
const { parseSource, HTML_PART_RE } = require("./markdown-source");
const { createConfiguredMarp } = require("./slide-map");
const { prepareVaultInput } = require("./vault-input");

// Check author input before Vault staging generates HTML for media.
function lintSource({ source, root }) {
    const markdown = normalizeMarkdown(fs.readFileSync(source, "utf8")).replace(
        /\r\n?/g,
        "\n",
    );
    const input = root
        ? prepareVaultInput({ source, root, markdown }).markdown
        : markdown;
    const findings = [];
    const report = (offset, message) => {
        const line = markdown.slice(0, offset).split("\n").length;
        findings.push(`${source}:${line}: ${message}`);
    };
    const header = frontmatterForMarkdown(markdown);
    if (header) {
        const style = parseDocument(header.content).get("style", true);
        if (style)
            report(
                markdown.indexOf("\n") + 1 + style.range[0],
                "Move frontmatter CSS into the theme.",
            );
    }
    for (const part of parseSource(markdown)) {
        if (part.type !== "html") continue;
        for (const match of part.content.matchAll(HTML_PART_RE)) {
            if (match[0].startsWith("<!--")) continue;
            if (
                /^<(?:div|span|table|figure|figcaption|style|section|center|font)\b|\sstyle\s*=/i.test(
                    match[0],
                )
            ) {
                report(
                    part.position(match.index),
                    "Use Markdown, columns and captions instead of layout HTML.",
                );
                break;
            }
        }
    }
    // Parse only. No browser, diagram compiler, or author-supplied config.
    createConfiguredMarp().markdown.parse(input, {});
    return findings;
}

module.exports = { lintSource };
