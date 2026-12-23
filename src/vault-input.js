const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { normalizeMarkdown } = require("./markdown-input");
const {
    createVaultResolver,
    resolveVaultAsset,
} = require("./vault-input-paths");
const {
    applyEdits,
    extractInternalNotes,
    rewriteBody,
    rewriteCss,
    rewriteFrontmatter,
    rewriteHtml,
    splitInput,
} = require("./vault-input-markdown");

function inspectCopiedAsset(source, extension) {
    if (extension !== ".css" && extension !== ".svg") return;
    const content = fs.readFileSync(source, "utf8");
    function check(reference) {
        if (!/^(?:#|data:|https?:\/\/)/i.test(reference)) {
            throw new Error(
                "Local dependencies inside copied CSS or SVG files are unsupported. Inline the CSS or use a self-contained SVG.",
            );
        }
        return reference;
    }
    if (extension === ".css") rewriteCss(content, check);
    else rewriteHtml(content, false, check, "svg");
}

/**
 * Return a render-only Markdown projection and the files the caller must stage.
 * Metadata and internalNotes describe the original authoring input and belong
 * to local callers. Never put them in a published artifact.
 */
function prepareVaultInput({ root, source, markdown, distribution = false, staticMedia = false }) {
    if (typeof markdown !== "string")
        throw new TypeError("Vault Markdown must be a string.");
    const resolve = createVaultResolver(root, source);
    const assets = new Map();

    function stage(reference, { wiki = false, attribute, tag, expectedKind } = {}) {
        if (
            attribute === "href" &&
            ["a", "area"].includes(tag) &&
            /^(?:mailto:|tel:)/i.test(reference)
        ) {
            return reference;
        }
        const asset = resolve(reference, { wiki, expectedKind });
        if (!asset) return reference;
        if (!assets.has(asset.source)) {
            const extension = path.extname(asset.source).toLowerCase();
            const digest = createHash("sha256")
                .update(asset.source)
                .digest("hex");
            inspectCopiedAsset(asset.source, extension);
            assets.set(asset.source, {
                source: asset.source,
                target: `assets/vault/${digest}${extension}`,
            });
        }
        const suffix = asset.suffix.replace(
            /[\s<>"'\\]/g,
            (char) => "%" + char.charCodeAt(0).toString(16).padStart(2, "0"),
        );
        return assets.get(asset.source).target + suffix;
    }

    const normalized = normalizeMarkdown(markdown);
    const endings = normalized.match(/\r\n|\r|\n/g) || [];
    const { header, prefix, closing, body } = splitInput(
        normalized.replace(/\r\n?/g, "\n"),
    );
    const frontmatter = rewriteFrontmatter(header, stage);
    const renderHeader = prefix + frontmatter.content + closing;
    const headingLines = (renderHeader.match(/\n/g) || []).length;
    const paddedBody = "\n".repeat(headingLines) + body;
    const extracted = extractInternalNotes(paddedBody);
    const renderBody = applyEdits(
        extracted.markdown,
        rewriteBody(extracted.markdown, distribution, stage, {
            renderHeader, staticMedia,
        }),
    ).slice(headingLines);
    const output = (renderHeader + renderBody)
        .split("\n")
        .map((line, index) => line + (endings[index] || ""))
        .join("");
    return {
        markdown: output,
        assets: [...assets.values()],
        internalNotes: extracted.internalNotes,
        metadata: frontmatter.metadata,
    };
}

module.exports = { prepareVaultInput, resolveVaultAsset };
