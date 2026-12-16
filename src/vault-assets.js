const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { createMediaVisibility } = require("./media-visibility");
const { mediaKind, readMediaMetadata } = require("./media-metadata");

function posixPath(file) {
    return file.split(path.sep).join("/");
}

function relativePath(root, file) {
    return posixPath(path.relative(root, file));
}

function normalizeSlashes(value) {
    return String(value).replace(/\\/g, "/");
}

function isPathInside(root, file) {
    const relative = path.relative(root, file);
    return (
        relative === "" ||
        (!relative.startsWith("..") && !path.isAbsolute(relative))
    );
}

function numberedFolderName(name) {
    return /^\d+[_ -]/.test(name);
}

function systemNumberedFolder(name) {
    return /^99[_ -]?system(?:[_ -]|$)/i.test(name);
}

function sensitivePathPart(part) {
    return /^(?:secrets?|credentials?|passwords?|keychain)$/i.test(part);
}

function vaultSpecificExclusion(root, file) {
    if (!isPathInside(root, file)) return "outside-vault";
    const parts = path.relative(root, file).split(path.sep).filter(Boolean);
    if (parts.some(sensitivePathPart)) return "sensitive-path";
    if (parts[0] && systemNumberedFolder(parts[0])) return "system-path";
    return null;
}

function decodeTarget(target) {
    let text = String(target || "").trim();
    if (text.startsWith("<") && text.endsWith(">"))
        text = text.slice(1, -1).trim();
    text = text.split(/[?#]/, 1)[0];
    try {
        text = decodeURIComponent(text);
    } catch {
        /* Keep the original spelling for a useful missing-reference diagnostic. */
    }
    return normalizeSlashes(text).trim();
}

function mediaTarget(target) {
    const clean = decodeTarget(target);
    if (!clean || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(clean)) return null;
    if (/^(?:[a-z]:[\\/]|\\\\)/i.test(String(target).trim())) return null;
    if (mediaKind(clean) === "other") return null;
    return clean;
}

function lineWithoutInlineCode(line) {
    return line.replace(/`[^`\n]*`/g, "");
}

function nearbyContext(lines, lineNumber) {
    const at = lineNumber - 1;
    const selected = [lines[at]?.trim()].filter(Boolean);
    for (const direction of [-1, 1]) {
        for (let distance = 1; distance <= 3; distance++) {
            const value = lines[at + direction * distance]?.trim();
            if (!value) continue;
            if (/^---\s*$/.test(value)) break;
            if (direction > 0 && /^<!--\s*caption\s*-->$/.test(value)) continue;
            if (direction < 0) selected.unshift(value);
            else selected.push(value);
            break;
        }
    }
    return selected.join(" ⏎ ").slice(0, 4096);
}

function lexicallyExcludedTarget(target) {
    const parts = normalizeCandidate(target).split("/").filter(Boolean);
    return parts.some(
        (part) =>
            part.startsWith(".") ||
            /^(?:[._]?private)(?:[._-]|$)/i.test(part) ||
            sensitivePathPart(part) ||
            /^(?:node_modules)$/i.test(part) ||
            systemNumberedFolder(part),
    );
}

function contextMentionsExcludedPath(context, excludedRelatives) {
    let text = String(context || "");
    try {
        text = decodeURIComponent(text);
    } catch {
        /* Inspect the original excerpt when it contains a bare percent sign. */
    }
    const normalized = text.normalize("NFC");
    return [...excludedRelatives].some((excluded) => {
        const name = baseName(excluded);
        return name && normalized.includes(name.normalize("NFC"));
    });
}

function redactReference(reference) {
    return {
        reference: "[excluded reference]",
        target: "[excluded reference]",
        origin: {
            ...reference.origin,
            context: "",
            lineText: "",
        },
    };
}

function scanMarkdownReferences(file, root) {
    let text;
    try {
        text = fs.readFileSync(file, "utf8");
    } catch (error) {
        return {
            references: [],
            diagnostic: {
                code: "source-unreadable",
                path: relativePath(root, file),
                message: `Cannot read Markdown source (${error.code || "error"}).`,
            },
        };
    }
    const source = relativePath(root, file);
    const lines = text.split(/\r?\n/);
    const references = [];
    const seen = new Set();
    let heading = null;
    let inFence = false;
    let fenceMarker = "";
    let inFrontmatter = lines[0]?.trim() === "---";
    let frontmatterDone = !inFrontmatter;

    function add(raw, line, lineText, syntax, embedded) {
        const target = mediaTarget(raw);
        if (!target) return;
        const key = `${line}\0${target}\0${syntax}`;
        if (seen.has(key)) return;
        seen.add(key);
        references.push({
            reference: String(raw).trim(),
            target,
            origin: {
                file: source,
                line,
                heading,
                context: nearbyContext(lines, line),
                scope:
                    inFrontmatter && !frontmatterDone ? "frontmatter" : "body",
                syntax,
                embedded,
                lineText: lineText.trim().slice(0, 1024),
            },
        });
    }

    for (const [index, originalLine] of lines.entries()) {
        const lineNumber = index + 1;
        const trimmed = originalLine.trim();
        if (
            inFrontmatter &&
            !frontmatterDone &&
            lineNumber > 1 &&
            /^---\s*$/.test(trimmed)
        ) {
            frontmatterDone = true;
            inFrontmatter = false;
            continue;
        }
        const fence = /^\s*(```+|~~~+)/.exec(originalLine);
        if (fence) {
            if (!inFence) {
                inFence = true;
                fenceMarker = fence[1][0];
            } else if (fence[1][0] === fenceMarker) {
                inFence = false;
            }
            continue;
        }
        if (inFence) continue;
        const headingMatch = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(
            originalLine,
        );
        if (headingMatch && !inFrontmatter) heading = headingMatch[2].trim();
        const line = lineWithoutInlineCode(originalLine);

        const wiki = /(!?)\[\[([^\][|#]+)(?:#[^\][|]*)?(?:\|[^\][]*)?\]\]/g;
        for (const match of line.matchAll(wiki)) {
            // In tables, Obsidian authors escape the embed size/alias separator as \|;
            // the escape backslash is markup, not part of the attachment name.
            const target = match[2].replace(/\\+$/, "");
            add(target, lineNumber, originalLine, "wikilink", match[1] === "!");
        }

        const markdown =
            /(!?)\[[^\]\n]*\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+[^)]*)?\)/g;
        for (const match of line.matchAll(markdown))
            add(
                match[2],
                lineNumber,
                originalLine,
                "markdown",
                match[1] === "!",
            );

        const definition = /^\s{0,3}\[[^\]\n]+\]:\s*(<[^>\n]+>|\S+)/.exec(line);
        if (definition)
            add(definition[1], lineNumber, originalLine, "markdown", true);

        if (inFrontmatter && !frontmatterDone) {
            const yamlValue =
                /^\s*[A-Za-z0-9_.-]+\s*:\s*(?:"([^"\n]+)"|'([^'\n]+)'|([^\s#]+))\s*(?:#.*)?$/.exec(
                    line,
                );
            if (yamlValue) {
                const value = yamlValue[1] || yamlValue[2] || yamlValue[3];
                const embeddedWiki =
                    /^(!?)\[\[([^\][|#]+)(?:#[^\][|]*)?(?:\|[^\][]*)?\]\]$/.exec(
                        value,
                    );
                add(
                    embeddedWiki ? embeddedWiki[2] : value,
                    lineNumber,
                    originalLine,
                    embeddedWiki ? "wikilink" : "yaml",
                    true,
                );
            }
        }

        const html = /\b(?:src|poster)\s*=\s*(["'])(.*?)\1/gi;
        for (const match of line.matchAll(html))
            add(match[2], lineNumber, originalLine, "html", true);

        const srcset = /\bsrcset\s*=\s*(["'])(.*?)\1/gi;
        for (const match of line.matchAll(srcset))
            for (const candidate of match[2].split(",")) {
                const target = candidate.trim().split(/\s+/, 1)[0];
                if (target) add(target, lineNumber, originalLine, "html", true);
            }

        const css = /\burl\(\s*(["']?)(.*?)\1\s*\)/gi;
        for (const match of line.matchAll(css))
            add(match[2], lineNumber, originalLine, "css", true);
    }
    return { references, diagnostic: null };
}

function extensionOf(file) {
    return path.posix.extname(file).slice(1).toLowerCase();
}

function baseName(file) {
    return path.posix.basename(file);
}

function normalizeCandidate(candidate) {
    const normalized = path.posix.normalize(normalizeSlashes(candidate));
    return normalized.replace(/^\.\//, "").replace(/^\/+/, "");
}

function markdownCandidates(sourceFile, target) {
    const clean = normalizeCandidate(target);
    const sourceDirectory = path.posix.dirname(sourceFile);
    const sourceRelative = normalizeCandidate(
        path.posix.join(sourceDirectory, target),
    );
    const vaultRelative = clean;
    return [...new Set([sourceRelative, vaultRelative])];
}

function equivalentPaths(assetPaths, candidate) {
    if (assetPaths.has(candidate)) return [candidate];
    const normalized = candidate.normalize("NFC");
    return [
        ...new Set(
            [...assetPaths.keys()].filter(
                (file) => file.normalize("NFC") === normalized,
            ),
        ),
    ].sort();
}

function exactReferenceResolution(assetPaths, candidate, missingPath) {
    const matches = equivalentPaths(assetPaths, candidate);
    if (matches.length === 1)
        return { status: "resolved", path: matches[0], candidates: matches };
    if (matches.length > 1)
        return { status: "ambiguous", path: null, candidates: matches };
    return { status: "missing", path: missingPath, candidates: [] };
}

function resolveVaultReference(reference, assetPaths) {
    const target = normalizeCandidate(reference.target);
    const wiki = reference.origin.syntax === "wikilink";

    if (!wiki) {
        // Markdown, HTML and CSS paths first keep document semantics: a
        // relative path next to the source wins before a Vault-root-relative
        // path. Obsidian also displays bare Markdown filenames through its
        // vault-wide unique-name lookup, so use that as a final fallback.
        for (const candidate of markdownCandidates(
            reference.origin.file,
            reference.target,
        )) {
            const resolution = exactReferenceResolution(
                assetPaths,
                candidate,
                target,
            );
            if (resolution.status !== "missing") return resolution;
        }
        const rawTarget = normalizeSlashes(reference.target);
        if (
            !rawTarget.includes("/") &&
            !rawTarget.startsWith("./") &&
            !rawTarget.startsWith("../")
        ) {
            const matches = [
                ...new Set(
                    [...assetPaths.keys()].filter(
                        (file) =>
                            baseName(file).normalize("NFC") ===
                            target.normalize("NFC"),
                    ),
                ),
            ];
            if (matches.length === 1)
                return {
                    status: "resolved",
                    path: matches[0],
                    candidates: matches,
                };
            if (matches.length > 1)
                return {
                    status: "ambiguous",
                    path: null,
                    candidates: matches.sort(),
                };
        }
        return { status: "missing", path: target, candidates: [] };
    }

    // Keep wiki resolution aligned with the Vault input contract: explicit
    // relative links are source-relative, paths containing folders are
    // Vault-relative, and a bare filename must be unique.
    const rawTarget = normalizeSlashes(reference.target);
    if (rawTarget.startsWith("./") || rawTarget.startsWith("../")) {
        const candidate = normalizeCandidate(
            path.posix.join(
                path.posix.dirname(reference.origin.file),
                rawTarget,
            ),
        );
        return exactReferenceResolution(assetPaths, candidate, candidate);
    }
    if (rawTarget.includes("/"))
        return exactReferenceResolution(assetPaths, target, target);

    const candidates = [...assetPaths.keys()].filter(
        (file) => baseName(file).normalize("NFC") === target.normalize("NFC"),
    );
    const unique = [...new Set(candidates)];
    if (unique.length === 1)
        return { status: "resolved", path: unique[0], candidates: unique };
    if (unique.length > 1)
        return { status: "ambiguous", path: null, candidates: unique.sort() };
    return { status: "missing", path: target, candidates: [] };
}

function encodeObsidianPath(file) {
    return file.replace(
        /[%#?|\[\]]/g,
        (character) =>
            `%${character.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase()}`,
    );
}

function makeObsidianLink(file) {
    return `![[${encodeObsidianPath(file)}]]`;
}

function escapeHtml(value) {
    return String(value ?? "").replace(
        /[&<>"']/g,
        (character) =>
            ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;",
            })[character],
    );
}

function regexEscape(character) {
    return character.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
}

function globPatternToRegExp(pattern) {
    let source = "";
    for (let index = 0; index < pattern.length; index++) {
        const character = pattern[index];
        if (character === "*") {
            if (pattern[index + 1] === "*") {
                while (pattern[index + 1] === "*") index++;
                if (pattern[index + 1] === "/") {
                    index++;
                    source += "(?:.*/)?";
                } else {
                    source += ".*";
                }
            } else {
                source += "[^/]*";
            }
        } else if (character === "?") {
            source += "[^/]";
        } else {
            source += regexEscape(character);
        }
    }
    return new RegExp(`^${source}$`);
}

function parseGitignoreRules(file, base) {
    let text;
    try {
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink()) return [];
        text = fs.readFileSync(file, "utf8");
    } catch {
        return [];
    }
    const rules = [];
    for (const rawLine of text.split(/\r?\n/)) {
        let line = rawLine.replace(/(?<!\\)\s+$/, "");
        if (!line || line.startsWith("#")) continue;
        let negated = false;
        if (line.startsWith("!")) {
            negated = true;
            line = line.slice(1);
        }
        line = line.replace(/\\([#!])/, "$1");
        let directoryOnly = false;
        if (line.endsWith("/")) {
            directoryOnly = true;
            line = line.replace(/\/+$/, "");
        }
        if (!line) continue;
        const anchored = line.startsWith("/");
        line = line.replace(/^\/+/, "");
        const hasSlash = line.includes("/");
        rules.push({
            base,
            negated,
            directoryOnly,
            anchored,
            hasSlash,
            pattern: line,
            regex: globPatternToRegExp(line),
        });
    }
    return rules;
}

function fallbackIgnoredByRules(relative, isDirectory, rules) {
    let ignored = false;
    for (const rule of rules) {
        if (rule.directoryOnly && !isDirectory) continue;
        if (
            rule.base &&
            relative !== rule.base &&
            !relative.startsWith(`${rule.base}/`)
        )
            continue;
        const local = rule.base
            ? relative.slice(rule.base.length).replace(/^\//, "")
            : relative;
        let matched;
        if (rule.anchored || rule.hasSlash) {
            matched = rule.regex.test(local);
        } else {
            const name = path.posix.basename(local);
            matched = rule.regex.test(name);
        }
        if (matched) ignored = !rule.negated;
    }
    return ignored;
}

function scanRootsForVault(root) {
    const base = path.basename(root);
    if (numberedFolderName(base) && !systemNumberedFolder(base)) return [root];
    let entries = [];
    try {
        entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
        return [];
    }
    const roots = entries
        .filter(
            (entry) =>
                entry.isDirectory() &&
                !entry.isSymbolicLink() &&
                numberedFolderName(entry.name) &&
                !systemNumberedFolder(entry.name),
        )
        .map((entry) => path.join(root, entry.name))
        .sort((a, b) => a.localeCompare(b, "en"));
    return roots.length ? roots : [root];
}

function referenceHitsExcludedPath(reference, excludedRelatives) {
    if (lexicallyExcludedTarget(reference.target)) return true;
    const rawTarget = normalizeSlashes(reference.target);
    const candidates =
        reference.origin.syntax === "wikilink" &&
        (rawTarget.startsWith("./") || rawTarget.startsWith("../"))
            ? [
                  normalizeCandidate(
                      path.posix.join(
                          path.posix.dirname(reference.origin.file),
                          rawTarget,
                      ),
                  ),
              ]
            : reference.origin.syntax === "wikilink"
              ? [normalizeCandidate(reference.target)]
              : markdownCandidates(reference.origin.file, reference.target);
    return [...excludedRelatives].some(
        (excluded) =>
            candidates.some(
                (candidate) =>
                    candidate === excluded ||
                    candidate.startsWith(`${excluded}/`),
            ) ||
            (!rawTarget.includes("/") &&
                baseName(excluded) === normalizeCandidate(rawTarget)),
    );
}

/**
 * Read-only inventory of Markdown notes and attachment files in an Obsidian
 * vault. Numbered vault folders are scan roots when present. Hidden, private,
 * ignored, system, sensitive, and symlinked paths are never traversed.
 */
function buildVaultAssetCatalog({
    vaultRoot,
    metadata = true,
    includeReferences = true,
} = {}) {
    const inputRoot = path.resolve(vaultRoot || process.cwd());
    const root = fs.realpathSync.native(inputRoot);
    const visibility = createMediaVisibility(root, { includePrivate: false });
    const scanRoots = scanRootsForVault(root);
    const diagnostics = [];
    const markdownFiles = [];
    const mediaFiles = [];
    let excludedCount = 0;
    let symlinkCount = 0;
    const excludedRelatives = new Set();

    function visible(file, isDirectory, fallbackRules = []) {
        const reason = vaultSpecificExclusion(root, file);
        if (reason) return false;
        if (!visibility.classify(file).visible) return false;
        if (
            visibility.ignoreSource === "path-only" &&
            fallbackIgnoredByRules(
                relativePath(root, file),
                isDirectory,
                fallbackRules,
            )
        )
            return false;
        return true;
    }

    function walk(directory, inheritedRules = []) {
        const rules = [
            ...inheritedRules,
            ...parseGitignoreRules(
                path.join(directory, ".gitignore"),
                relativePath(root, directory),
            ),
        ];
        let entries;
        try {
            entries = fs.readdirSync(directory, { withFileTypes: true });
        } catch (error) {
            diagnostics.push({
                code: "unreadable-directory",
                path: relativePath(root, directory),
                message: `Cannot list vault directory (${error.code || "error"}).`,
            });
            return;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
        const files = entries.map((entry) => path.join(directory, entry.name));
        try {
            visibility.prime(files);
        } catch (error) {
            diagnostics.push({
                code: "visibility-unavailable",
                path: relativePath(root, directory),
                message: error.message,
            });
            return;
        }
        for (const entry of entries) {
            const file = path.join(directory, entry.name);
            if (!visible(file, entry.isDirectory(), rules)) {
                excludedCount++;
                excludedRelatives.add(relativePath(root, file));
                continue;
            }
            if (entry.isSymbolicLink()) {
                symlinkCount++;
                diagnostics.push({
                    code: "symlink-skipped",
                    path: relativePath(root, file),
                    message:
                        "Vault cataloging does not follow or reuse symlinks; keep the attachment as a regular vault file.",
                });
                continue;
            }
            if (entry.isDirectory()) {
                walk(file, rules);
                continue;
            }
            if (!entry.isFile()) continue;
            if (/\.md$/i.test(entry.name)) markdownFiles.push(file);
            else if (mediaKind(file) !== "other") mediaFiles.push(file);
        }
    }

    const rootFallbackRules = parseGitignoreRules(
        path.join(root, ".gitignore"),
        "",
    );
    for (const scanRoot of scanRoots) {
        if (!visible(scanRoot, true, rootFallbackRules)) {
            excludedCount++;
            excludedRelatives.add(relativePath(root, scanRoot));
            continue;
        }
        walk(scanRoot, rootFallbackRules);
    }

    const assets = new Map();
    for (const file of mediaFiles.sort((a, b) => a.localeCompare(b, "en"))) {
        const relative = relativePath(root, file);
        let details = {
            bytes: null,
            hash: null,
            dimensions: {
                width: null,
                height: null,
                reason: metadata
                    ? "Cannot read media metadata."
                    : "Metadata not requested.",
            },
            metadataError: metadata ? "Cannot read media metadata." : null,
        };
        if (metadata) {
            try {
                details = readMediaMetadata(file, {
                    expectedStat: fs.lstatSync(file),
                });
            } catch (error) {
                details.metadataError = error.message;
            }
        }
        assets.set(relative, {
            path: relative,
            obsidianLink: makeObsidianLink(relative),
            kind: mediaKind(file),
            format: extensionOf(relative) || null,
            ...details,
            references: [],
            diagnostics: [],
        });
    }

    const unresolvedReferences = [];
    if (includeReferences) {
        for (const file of markdownFiles.sort((a, b) =>
            a.localeCompare(b, "en"),
        )) {
            const scanned = scanMarkdownReferences(file, root);
            if (scanned.diagnostic) diagnostics.push(scanned.diagnostic);
            for (const scannedReference of scanned.references) {
                const excludedReference = referenceHitsExcludedPath(
                    scannedReference,
                    excludedRelatives,
                );
                let reference = excludedReference
                    ? redactReference(scannedReference)
                    : scannedReference;
                if (
                    (!excludedReference &&
                        !visibility.contextVisible(
                            `${reference.origin.context}\n${reference.origin.lineText}`,
                        )) ||
                    contextMentionsExcludedPath(
                        `${reference.origin.context}\n${reference.origin.lineText}`,
                        excludedRelatives,
                    )
                ) {
                    reference = {
                        ...reference,
                        origin: {
                            ...reference.origin,
                            context: "",
                            lineText: "",
                        },
                    };
                }
                const resolution = resolveVaultReference(
                    scannedReference,
                    assets,
                );
                const enriched = {
                    reference: reference.reference,
                    target: reference.target,
                    origin: reference.origin,
                    resolution: excludedReference
                        ? { status: "missing", path: null, candidates: [] }
                        : resolution,
                };
                if (resolution.status === "resolved") {
                    const asset = assets.get(resolution.path);
                    if (asset) asset.references.push(enriched);
                } else {
                    unresolvedReferences.push(enriched);
                    diagnostics.push({
                        code: excludedReference
                            ? "excluded-reference"
                            : resolution.status === "ambiguous"
                              ? "ambiguous-reference"
                              : "missing-reference",
                        path: reference.origin.file,
                        line: reference.origin.line,
                        message: excludedReference
                            ? "Attachment reference names a hidden, private, system, sensitive, or control path and was not inspected."
                            : resolution.status === "ambiguous"
                              ? `Attachment reference '${reference.reference}' is ambiguous: ${resolution.candidates.slice(0, 5).join(", ")}${resolution.candidates.length > 5 ? ", …" : ""}. Use the vault-relative path shown by assets list.`
                              : `Attachment reference '${reference.reference}' does not match a scanned vault attachment. Use a vault-relative path from assets list or check exclusions.`,
                        candidates: excludedReference
                            ? []
                            : resolution.candidates,
                        heading: reference.origin.heading,
                    });
                }
            }
        }
    }

    const assetList = [...assets.values()].sort((a, b) =>
        a.path.localeCompare(b.path, "en"),
    );
    return {
        schemaVersion: 1,
        mode: "vault",
        vaultRoot: root,
        scanRoots: scanRoots.map((file) => relativePath(root, file) || "."),
        privacy: {
            includePrivate: false,
            ignoreSource: visibility.ignoreSource,
            hiddenPrivateSystemSensitiveExcluded: true,
        },
        excluded: {
            paths: excludedCount,
            symlinks: symlinkCount,
        },
        assets: assetList,
        unresolvedReferences,
        diagnostics,
    };
}

function inputPathInsideVault(text, catalog) {
    const candidates = [path.resolve(text)];
    try {
        const real = fs.realpathSync.native(candidates[0]);
        if (!candidates.includes(real)) candidates.push(real);
    } catch {
        /* A missing diagnostic input is still normalized as written. */
    }
    const match = candidates.find((candidate) =>
        isPathInside(catalog.vaultRoot, candidate),
    );
    return match ? relativePath(catalog.vaultRoot, match) : null;
}

function normalizeUsesInput(input, catalog) {
    let text = String(input || "").trim();
    const wiki = /^!?\[\[([^\][|#]+)(?:#[^\][|]*)?(?:\|[^\][]*)?\]\]$/.exec(
        text,
    );
    if (wiki) text = wiki[1];
    text = decodeTarget(text);
    if (!text) return "";
    if (path.isAbsolute(text))
        return inputPathInsideVault(text, catalog) || text;
    return normalizeCandidate(text);
}

function filterByUses(catalog, uses) {
    const wanted = normalizeUsesInput(uses, catalog);
    const exact = catalog.assets.filter((asset) => asset.path === wanted);
    const basename = catalog.assets.filter(
        (asset) => baseName(asset.path) === baseName(wanted),
    );
    const suffix = catalog.assets.filter((asset) =>
        asset.path.endsWith(`/${wanted}`),
    );
    const matches = exact.length ? exact : suffix.length ? suffix : basename;
    const unique = [
        ...new Map(matches.map((asset) => [asset.path, asset])).values(),
    ];
    if (unique.length === 0)
        throw new Error(
            "No visible vault asset matches --uses; check the vault-relative path and exclusions.",
        );
    if (unique.length > 1)
        throw new Error(
            `--uses is ambiguous (${unique.map((asset) => asset.path).join(", ")}); use the full vault-relative path.`,
        );
    return unique;
}

function normalizeSourceInput(input, catalog) {
    const text = decodeTarget(input);
    if (!text) return "";
    if (path.isAbsolute(text))
        return inputPathInsideVault(text, catalog) || text;
    return normalizeCandidate(text);
}

/** Filter an already built vault catalog without rescanning or mutating files. */
function searchVaultAssetCatalog(
    catalog,
    query = "",
    { type, uses, usedBy } = {},
) {
    const needle = String(query).normalize("NFKC").toLocaleLowerCase();
    const usedByNeedle = usedBy ? normalizeSourceInput(usedBy, catalog) : null;
    const useSelection = uses ? filterByUses(catalog, uses) : null;
    const usePaths = useSelection
        ? new Set(useSelection.map((asset) => asset.path))
        : null;
    const assets = catalog.assets.filter((asset) => {
        if (type && asset.kind !== type && asset.format !== type) return false;
        if (usePaths && !usePaths.has(asset.path)) return false;
        if (
            usedByNeedle &&
            !asset.references.some(
                (reference) =>
                    reference.origin.file === usedByNeedle ||
                    reference.origin.file.startsWith(`${usedByNeedle}/`),
            )
        )
            return false;
        if (!needle) return true;
        const haystack = [
            asset.path,
            baseName(asset.path),
            asset.obsidianLink,
            asset.kind,
            asset.format,
            ...asset.references.flatMap((reference) => [
                reference.origin.context,
                reference.origin.heading,
                reference.reference,
            ]),
        ]
            .filter(Boolean)
            .join("\n")
            .normalize("NFKC")
            .toLocaleLowerCase();
        return haystack.includes(needle);
    });
    return { ...catalog, assets };
}

/** Static local vault preview; reads media in place and never copies it. */
function renderVaultCatalogHtml(catalog) {
    const href = (file) =>
        escapeHtml(pathToFileURL(path.join(catalog.vaultRoot, file)).href);
    const cards = catalog.assets
        .map((asset) => {
            const media =
                asset.kind === "image"
                    ? `<img loading="lazy" src="${href(asset.path)}" alt="">`
                    : asset.kind === "video"
                      ? `<video controls preload="none" src="${href(asset.path)}"></video>`
                      : asset.kind === "audio"
                        ? `<audio controls preload="none" src="${href(asset.path)}"></audio>`
                        : "";
            const references = asset.references
                .map(
                    ({ origin }) =>
                        `<li><a href="${href(origin.file)}#L${origin.line}">${escapeHtml(origin.file)}:${origin.line}</a>${origin.heading ? ` · ${escapeHtml(origin.heading)}` : ""}<pre>${escapeHtml(origin.context)}</pre></li>`,
                )
                .join("");
            return `<article>${media}<h2><a href="${href(asset.path)}">${escapeHtml(asset.path)}</a></h2><p><code>${escapeHtml(asset.obsidianLink)}</code></p><p>${escapeHtml(asset.kind)} · ${asset.bytes ?? "?"} bytes</p><ul>${references}</ul></article>`;
        })
        .join("\n");
    const diagnostics = catalog.diagnostics
        .map(
            (item) =>
                `<li>${escapeHtml(item.path || "")}${item.line ? `:${item.line}` : ""} · ${escapeHtml(item.code)} · ${escapeHtml(item.message)}</li>`,
        )
        .join("");
    return `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file:; media-src file:; style-src 'unsafe-inline'"><title>Vault media catalog</title><style>body{font:16px system-ui;margin:2rem;background:#f5f6f8;color:#172033}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:1rem}article{background:white;padding:1rem;border:1px solid #d5dae2;border-radius:8px;overflow-wrap:anywhere}img,video{width:100%;height:220px;object-fit:contain}h2{font-size:1rem}pre{white-space:pre-wrap;font:13px monospace}a{color:#185abd}</style><h1>Vault media catalog</h1><p>${catalog.assets.length} entries · scan roots ${escapeHtml(catalog.scanRoots.join(", "))} · hidden/private/system/sensitive excluded</p><ul>${diagnostics}</ul><main>${cards}</main></html>`;
}

module.exports = {
    buildVaultAssetCatalog,
    searchVaultAssetCatalog,
    renderVaultCatalogHtml,
    makeObsidianLink,
    encodeObsidianPath,
};
