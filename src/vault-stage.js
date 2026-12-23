const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { isPathInside } = require("./media-reference-graph");

const mediaTypes = {
    ".apng": "image/apng",
    ".heic": "image/heic",
    ".heif": "image/heif",
    ".avif": "image/avif",
    ".bmp": "image/bmp",
    ".css": "text/css",
    ".gif": "image/gif",
    ".ico": "image/x-icon",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".tif": "image/tiff",
    ".tiff": "image/tiff",
    ".webp": "image/webp",
    ".aac": "audio/aac",
    ".flac": "audio/flac",
    ".m4a": "audio/mp4",
    ".mp3": "audio/mpeg",
    ".oga": "audio/ogg",
    ".opus": "audio/ogg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".avi": "video/x-msvideo",
    ".mkv": "video/x-matroska",
    ".mpeg": "video/mpeg",
    ".mpg": "video/mpeg",
    ".m4v": "video/mp4",
    ".mov": "video/quicktime",
    ".mp4": "video/mp4",
    ".ogv": "video/ogg",
    ".webm": "video/webm",
    ".vtt": "text/vtt",
    ".eot": "application/vnd.ms-fontobject",
    ".otf": "font/otf",
    ".ttf": "font/ttf",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".pdf": "application/pdf",
};

function vaultMediaType(file) {
    return mediaTypes[path.extname(file).toLowerCase()];
}

function canonicalOutput(file) {
    try {
        return fs.realpathSync.native(file);
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        // An existing but dangling link must never be treated as a new file.
        if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink())
            throw new Error(
                "Vault mode refuses an output through a dangling link.",
            );
        return path.join(
            canonicalOutput(path.dirname(file)),
            path.basename(file),
        );
    }
}

function assertOutsideVault(root, file) {
    if (isPathInside(root, file) || isPathInside(root, canonicalOutput(file)))
        throw new Error(
            "Vault mode requires output outside the Vault. Choose an external output path.",
        );
}

function openVault(rootArg, sourceArg) {
    if (!rootArg.trim()) throw new Error("--vault requires a directory path.");
    const requestedRoot = path.resolve(rootArg);
    const root = fs.realpathSync.native(requestedRoot);
    if (!fs.statSync(root).isDirectory())
        throw new Error("--vault requires a directory path.");
    const source = path.resolve(sourceArg);
    if (!/\.(?:md|markdown)$/i.test(source))
        throw new Error("--vault requires a single Markdown file.");
    const input = isPathInside(requestedRoot, source)
        ? path.join(root, path.relative(requestedRoot, source))
        : source;
    checkSource(root, input);
    return { root, source, input };
}

function checkSource(root, source) {
    const real = fs.realpathSync.native(source);
    if (
        !isPathInside(root, source) ||
        !isPathInside(root, real) ||
        !fs.statSync(real).isFile()
    )
        throw new Error(
            "Vault input must be a Markdown file inside the Vault.",
        );
    return real;
}

function prepareVaultStage({ root, input, distribution, staticMedia }) {
    const { prepareVaultInput } = require("./vault-input");
    const realSource = checkSource(root, input);
    const markdown = fs.readFileSync(realSource, "utf8");
    const prepared = prepareVaultInput({
        root,
        source: input,
        markdown,
        distribution,
        staticMedia,
    });
    const lines = (value) => value.split(/\r\n|\r|\n/).length;
    if (lines(markdown) !== lines(prepared.markdown))
        throw new Error(
            "Vault preparation did not preserve source line numbers.",
        );

    const temporary = fs.realpathSync.native(os.tmpdir());
    assertOutsideVault(root, temporary);
    const workspace = fs.mkdtempSync(path.join(temporary, "marpx-vault-"));
    const directory = path.join(workspace, "deck");
    const runtimeDirectory = path.join(workspace, "runtime");
    const deckPath = path.join(directory, "slide.md");
    const assets = new Map();
    const dispose = () =>
        fs.rmSync(workspace, { recursive: true, force: true });

    try {
        fs.mkdirSync(directory);
        fs.mkdirSync(runtimeDirectory);
        fs.writeFileSync(deckPath, prepared.markdown, {
            flag: "wx",
            mode: 0o600,
        });
        for (const { source: assetSource, target } of prepared.assets) {
            if (
                !path.isAbsolute(assetSource) ||
                !target ||
                path.isAbsolute(target) ||
                /[\\:\0]/.test(target) ||
                target
                    .split("/")
                    .some(
                        (component) => !component || component.startsWith("."),
                    ) ||
                /\.(?:md|markdown)$/i.test(target) ||
                !vaultMediaType(target)
            )
                throw new Error(
                    "Vault preparation returned an unsafe asset path.",
                );
            const real = fs.realpathSync.native(assetSource);
            const targetPath = path.join(directory, target);
            if (
                !isPathInside(root, real) ||
                real === realSource ||
                /\.(?:md|markdown)$/i.test(real) ||
                path
                    .relative(root, real)
                    .split(path.sep)
                    .some((name) => name.startsWith(".")) ||
                !fs.statSync(real).isFile()
            )
                throw new Error(
                    "Vault preparation returned an asset outside its allowed scope.",
                );
            fs.mkdirSync(path.dirname(targetPath), { recursive: true });
            fs.copyFileSync(real, targetPath, fs.constants.COPYFILE_EXCL);
            assets.set(targetPath, { source: assetSource, real });
        }
        return { directory, runtimeDirectory, deckPath, assets, dispose };
    } catch (error) {
        dispose();
        throw error;
    }
}

module.exports = {
    assertOutsideVault,
    openVault,
    prepareVaultStage,
    vaultMediaType,
};
