const fs = require("node:fs");
const path = require("node:path");
const { isPathInside } = require("./media-reference-graph");
const { mediaKind } = require("./media-metadata");
const { createMediaVisibility } = require("./media-visibility");

const excludedComponent =
    /^(?:\.|_?private(?:[._-]|$)|(?:node_modules|secrets?|credentials?|passwords?|keychain)$)/i;
const systemFolder = /^99[_ -]?system(?:[_ -]|$)/i;

function privateComponent(part, topLevel) {
    return (
        excludedComponent.test(part) || (topLevel && systemFolder.test(part))
    );
}

function localReference(reference) {
    if (typeof reference !== "string" || !reference.trim()) {
        throw new Error("An asset reference must name a file.");
    }
    const value = reference.trim();
    if (/^(?:https?:\/\/|data:|#)/i.test(value)) return null;
    const [, raw, suffix] = /^([^?#]*)(.*)$/s.exec(value);
    let file;
    try {
        file = decodeURIComponent(raw);
    } catch {
        throw new Error("Invalid URL encoding in an asset reference.");
    }
    if (
        !file ||
        /[\\:\u0000-\u001f\u007f]/.test(file) ||
        /[\u0000-\u001f\u007f]/.test(suffix) ||
        file.startsWith("/")
    ) {
        throw new Error("An asset reference must use a relative Vault path.");
    }
    return { file, suffix };
}

function isAsset(file) {
    return mediaKind(file) !== "other" || /\.(?:css|vtt)$/i.test(file);
}

function createVaultResolver(root, source) {
    if (!path.isAbsolute(root) || !path.isAbsolute(source)) {
        throw new TypeError("Vault root and source must be absolute paths.");
    }
    if (!isPathInside(root, source)) {
        throw new Error("Presentation source is outside the selected Vault.");
    }
    const sourceRelative = path.relative(root, source);
    root = fs.realpathSync.native(root);
    if (!fs.statSync(root).isDirectory())
        throw new Error("Vault root must be a directory.");
    source = path.join(root, sourceRelative);
    const visibility = createMediaVisibility(root);

    function resolvePath(parts, { optional = false } = {}) {
        const resolved = [];
        const pending = [...parts];
        let hops = 0;
        while (pending.length > 0) {
            const part = pending.shift();
            if (!part || part === ".") continue;
            if (part === "..") {
                if (resolved.length === 0) {
                    throw new Error(
                        "An asset path escapes the selected Vault.",
                    );
                }
                resolved.pop();
                continue;
            }
            const next = path.join(root, ...resolved, part);
            if (
                privateComponent(part, resolved.length === 0) ||
                !visibility.classify(next).visible
            ) {
                throw new Error("A Vault path is private or ignored.");
            }
            const stats = fs.lstatSync(next, { throwIfNoEntry: false });
            if (!stats) {
                if (optional && pending.length === 0 && hops === 0) return null;
                throw new Error("Vault path does not exist.");
            }
            if (stats.isSymbolicLink()) {
                const target = fs.readlinkSync(next);
                if (
                    ++hops > 40 ||
                    path.isAbsolute(target) ||
                    /[:\\]/.test(target)
                ) {
                    throw new Error("Unsafe Vault symlink.");
                }
                pending.unshift(...target.split("/"));
                continue;
            }
            if (pending.length > 0 && !stats.isDirectory()) {
                throw new Error("A Vault path component must be a directory.");
            }
            resolved.push(part);
        }
        const candidate = path.join(root, ...resolved);
        const real = fs.realpathSync.native(candidate);
        if (
            !isPathInside(root, real) ||
            !visibility.classify(real).visible ||
            path
                .relative(root, real)
                .split(path.sep)
                .some((part, index) => privateComponent(part, index === 0))
        ) {
            throw new Error(
                "A Vault path resolves outside the permitted files.",
            );
        }
        if (!fs.statSync(real).isFile()) {
            throw new Error("A Vault path must resolve to a regular file.");
        }
        return real;
    }

    const sourceParts = path.relative(root, source).split(path.sep);
    resolvePath(sourceParts, { optional: true });
    const sourceDir = sourceParts.slice(0, -1);
    let byName;
    function indexAssets() {
        byName = new Map();
        const pending = [""];
        while (pending.length > 0) {
            const dir = pending.pop();
            for (const entry of fs.readdirSync(path.join(root, dir), {
                withFileTypes: true,
            })) {
                if (privateComponent(entry.name, !dir)) continue;
                const file = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    pending.push(file);
                } else if (
                    (entry.isFile() || entry.isSymbolicLink()) &&
                    isAsset(entry.name)
                ) {
                    const name = entry.name.normalize("NFC");
                    if (!byName.has(name)) byName.set(name, []);
                    byName.get(name).push(file);
                }
            }
        }
    }

    function wikiPath(file) {
        if (file.startsWith("./") || file.startsWith("../")) {
            return resolvePath([...sourceDir, ...file.split("/")]);
        }
        const parts = file.split("/");
        if (parts.length > 1) {
            return resolvePath(parts);
        }
        if (!byName) indexAssets();
        const candidates = byName.get(file.normalize("NFC")) || [];
        const absolute = candidates.map((item) => path.join(root, item));
        visibility.prime(absolute);
        const matches = absolute.filter(
            (item) => visibility.classify(item).visible,
        );
        if (matches.length > 1) {
            throw new Error(
                "Ambiguous Vault embed. Use a Vault-relative path.",
            );
        }
        if (matches.length === 0) throw new Error("Vault embed was not found.");
        return resolvePath(path.relative(root, matches[0]).split(path.sep));
    }

    function resolve(reference, { wiki = false, expectedKind } = {}) {
        const parsed = localReference(reference);
        if (!parsed) {
            if (wiki) throw new Error("Vault embeds must name a local asset.");
            return null;
        }
        if (
            !isAsset(parsed.file) ||
            (expectedKind && mediaKind(parsed.file) !== expectedKind) ||
            (wiki && !["image", "video"].includes(mediaKind(parsed.file)))
        ) {
            throw new Error("Unsupported Vault asset type.");
        }
        const absolute = wiki
            ? wikiPath(parsed.file)
            : resolvePath([...sourceDir, ...parsed.file.split("/")]);
        if (
            !isAsset(absolute) ||
            path.extname(absolute).toLowerCase() !==
                path.extname(parsed.file).toLowerCase()
        ) {
            throw new Error(
                "A Vault asset resolves to an incompatible file type.",
            );
        }
        return { source: absolute, suffix: parsed.suffix };
    }

    return resolve;
}

const wikiEmbed = /^!\[\[([^\n[\]|]+)(?:\|([1-9]\d*)(?:x([1-9]\d*))?)?\]\]$/;

function resolveVaultAsset({ root, source, reference }) {
    const resolve = createVaultResolver(root, source);
    const wiki = wikiEmbed.exec(reference);
    const asset = resolve(wiki ? wiki[1] : reference, { wiki: Boolean(wiki) });
    if (!asset)
        throw new Error("The reference does not name a local Vault asset.");
    return asset.source;
}

module.exports = { createVaultResolver, resolveVaultAsset, wikiEmbed };
