const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { parseDocument } = require("htmlparser2");
const { rewriteReferences } = require("./bundle-references");
const { isPathInside } = require("./media-reference-graph");
const { stripPrivateHtml, trustedScriptHashes } = require("./portable-bundle");
const { vaultMediaType } = require("./vault-stage");

let trustedScripts;

function localReference(
    reference,
    { tag, attribute },
    root,
    from,
    interactive,
) {
    const value = reference.trim();
    if (/[\u0000-\u001f]/.test(value))
        throw new Error("Vault rendering encountered an unsafe resource URL.");
    if (!value || value.startsWith("#") || /^(?:https?:)?\/\//i.test(value))
        return undefined;
    const link = ["a", "area"].includes(tag) && attribute === "href";
    if (
        link &&
        (/^(?:mailto|tel):/i.test(value) ||
            (interactive && /^obsidian:/i.test(value)))
    )
        return undefined;
    if (
        /^data:(?:image\/|font\/|audio\/|video\/|application\/(?:x-font-woff|font-woff)[;,])/i.test(
            value,
        )
    )
        return undefined;

    const [encoded] = value.split(/[?#]/, 1);
    let decoded;
    try {
        decoded = decodeURIComponent(encoded);
    } catch {
        throw new Error("Vault rendering encountered an invalid resource URL.");
    }
    if (
        !decoded ||
        /^[\/\\]/.test(decoded) ||
        /[\\:\u0000-\u001f]/.test(decoded)
    )
        throw new Error("Vault rendering requires staged local resources.");
    const file = path.resolve(path.dirname(from), decoded);
    if (
        !isPathInside(root, file) ||
        !vaultMediaType(file) ||
        !fs.statSync(file, { throwIfNoEntry: false })?.isFile() ||
        !isPathInside(root, fs.realpathSync.native(file))
    )
        throw new Error(`Vault resource was not staged: ${value}`);
    return { file, fragment: value.match(/#.*$/)?.[0] ?? "" };
}

function inspectMarkup(source, { runtime = false, kind = "html" } = {}) {
    const document = parseDocument(source, { xmlMode: kind === "svg" });
    function visit(node) {
        const tag = node.name?.toLowerCase();
        const attributes = Object.keys(node.attribs ?? {}).map((name) =>
            name.toLowerCase(),
        );
        if (
            [
                "base",
                "embed",
                "foreignobject",
                "frame",
                "iframe",
                "object",
                "portal",
                "form",
            ].includes(tag) ||
            attributes.some(
                (name) =>
                    /^on[a-z]/i.test(name) ||
                    [
                        "xml:base",
                        "srcdoc",
                        "http-equiv",
                        "ping",
                        "background",
                    ].includes(name),
            )
        ) {
            // Marp wraps every slide in an SVG foreignObject; raw SVG attachments
            // are separate documents and do not need this built-in wrapper.
            if (
                !(
                    tag === "foreignobject" &&
                    kind === "html" &&
                    attributes.every((name) =>
                        [
                            "width",
                            "height",
                            "x",
                            "y",
                            "requiredextensions",
                        ].includes(name),
                    )
                )
            )
                throw new Error(
                    "Vault rendering encountered unsupported active HTML or SVG.",
                );
        }
        if (tag === "script") {
            const script = node.children
                .map((child) => child.data || "")
                .join("")
                .trim();
            const hash = createHash("sha256").update(script).digest("hex");
            if (
                !runtime ||
                node.attribs?.src ||
                node.attribs?.href ||
                !(trustedScripts ??= trustedScriptHashes()).has(hash)
            )
                throw new Error(
                    "Vault rendering encountered unsupported custom JavaScript.",
                );
        }
        for (const child of node.children ?? []) visit(child);
    }
    visit(document);
}

function checkReferences(
    source,
    kind,
    root,
    from,
    interactive,
    replace = (reference) => reference,
) {
    const result = rewriteReferences(source, {
        kind,
        includeLinks: true,
        includeMetadata: true,
        onReference(reference, context) {
            const local = localReference(
                reference,
                context,
                root,
                from,
                interactive,
            );
            return local ? replace(reference, local) : reference;
        },
    });
    if (result.unsupported.length)
        throw new Error(
            "Vault rendering encountered an unsupported resource reference.",
        );
    return result.content;
}

function assertVaultRender({ html, css, directory, interactive = false }) {
    const root = fs.realpathSync.native(directory);
    const from = path.join(root, "slide.md");
    inspectMarkup(html, { runtime: true });
    checkReferences(html, "html", root, from, interactive);
    checkReferences(css, "css", root, from, interactive);
}

function inspectVaultAssets(stage, interactive) {
    for (const file of stage.assets.keys()) {
        const mime = vaultMediaType(file);
        if (mime !== "text/css" && mime !== "image/svg+xml") continue;
        const kind = mime === "text/css" ? "css" : "svg";
        const source = fs.readFileSync(file, "utf8");
        if (kind === "svg") inspectMarkup(source, { kind });
        checkReferences(source, kind, stage.directory, file, interactive);
    }
}

function standaloneVaultHtml(html, stage) {
    const encoded = new Map();
    const inProgress = new Set();

    function inline(_reference, { file, fragment }) {
        if (!stage.assets.has(file))
            throw new Error("Vault HTML requires a staged asset.");
        if (inProgress.has(file))
            throw new Error(
                "Cyclic resource references cannot be inlined. Use --zip.",
            );
        if (!encoded.has(file)) {
            inProgress.add(file);
            const mime = vaultMediaType(file);
            let data = fs.readFileSync(file);
            if (mime === "text/css" || mime === "image/svg+xml") {
                const kind = mime === "text/css" ? "css" : "svg";
                data = Buffer.from(
                    checkReferences(
                        data.toString("utf8"),
                        kind,
                        stage.directory,
                        file,
                        false,
                        inline,
                    ),
                );
            }
            encoded.set(file, `data:${mime};base64,${data.toString("base64")}`);
            inProgress.delete(file);
        }
        return encoded.get(file) + fragment;
    }

    return checkReferences(
        stripPrivateHtml(html).content,
        "html",
        stage.directory,
        stage.deckPath,
        false,
        inline,
    );
}

module.exports = { assertVaultRender, inspectVaultAssets, standaloneVaultHtml };
