const { isDeepStrictEqual } = require("node:util");
const { layoutMarker, parseLayoutMarker } = require("./layout-markers");
const MarkdownIt = require("markdown-it");
const autolink = require("markdown-it/lib/rules_inline/autolink.mjs").default;
const htmlInline =
    require("markdown-it/lib/rules_inline/html_inline.mjs").default;
const image = require("markdown-it/lib/rules_inline/image.mjs").default;
const link = require("markdown-it/lib/rules_inline/link.mjs").default;
const { parseDocument } = require("htmlparser2");
const {
    parseDocument: parseYaml,
    isMap,
    isScalar,
    isSeq,
    stringify,
} = require("yaml");
const { frontmatterForMarkdown } = require("./markdown-input");
const { rewriteReferences } = require("./bundle-references");
const parseCss = require("postcss-value-parser");
const { mediaKind } = require("./media-metadata");
const { wikiEmbed } = require("./vault-input-paths");

const globalDirectives = new Set([
    "headingDivider",
    "size",
    "style",
    "theme",
    "logos",
    "logoDisplay",
    "plotStyle",
    "plotPalette",
    "lang",
    "title",
    "description",
    "author",
    "keywords",
    "url",
    "image",
    "math",
]);
const localDirectives = new Set([
    "backgroundColor",
    "backgroundImage",
    "backgroundPosition",
    "backgroundRepeat",
    "backgroundSize",
    "class",
    "color",
    "header",
    "footer",
    "paginate",
    "transition",
    "autoBody",
    "hide",
    "section",
    "toc",
    "scroll",
]);
const privateMarker = /\[!internal(?=[^\w-]|$)/i;
const privateSyntax = /(?:\[!internal(?=[^\w-]|$)|\[\[|%%)/i;
const dynamicTags = new Set([
    "base",
    "iframe",
    "frame",
    "meta",
    "script",
    "form",
    "noscript",
    "animate",
    "animatetransform",
    "animatemotion",
    "set",
]);

const parser = new MarkdownIt({ html: true });
parser.normalizeLink = (value) => value;
// Diagnose unsupported destinations ourselves instead of turning them into text.
parser.validateLink = () => true;

parser.inline.ruler.before("link", "vault_wiki", (state, silent) => {
    const content = state.src.slice(state.pos, state.posMax);
    if (!/^(?:!?\[\[|\[!internal(?=[^\w-]|$)|%%)/i.test(content)) return false;
    const match = /^(?:!?\[\[[^\n]*?\]\]|\[!internal\][+-]?|%%)/i.exec(content);
    const raw = match?.[0] ?? content.slice(0, 2);
    if (!silent) {
        const token = state.push("vault_wiki", "", 0);
        token.content = raw;
        token.meta = { start: state.pos, end: state.pos + raw.length };
    }
    state.pos += raw.length;
    return true;
});

function trackInline(name, tokenType, rule) {
    parser.inline.ruler.at(name, (state, silent) => {
        const start = state.pos;
        const count = state.tokens.length;
        if (!rule(state, silent)) return false;
        if (!silent) {
            const token = state.tokens
                .slice(count)
                .find((item) => item.type === tokenType);
            if (token) {
                const labelEnd =
                    name === "link" || name === "image"
                        ? state.md.helpers.parseLinkLabel(
                              state,
                              start + Number(name === "image"),
                              name === "link",
                          ) + 1
                        : undefined;
                token.meta = { start, end: state.pos, labelEnd, rule: name };
            }
        }
        return true;
    });
}

trackInline("html_inline", "html_inline", htmlInline);
trackInline("image", "image", image);
trackInline("link", "link_open", link);
trackInline("autolink", "link_open", autolink);

parser.inline.ruler.after("image", "vault_broken_image", (state, silent) => {
    if (!state.src.startsWith("![", state.pos)) return false;
    const labelEnd = state.md.helpers.parseLinkLabel(
        state,
        state.pos + 1,
        false,
    );
    if (labelEnd < 0 || !"([".includes(state.src[labelEnd + 1] || " "))
        return false;
    if (!silent) {
        state.push("vault_broken_image", "", 0).meta = {
            start: state.pos,
            end: labelEnd + 1,
        };
    }
    state.pos = labelEnd + 1;
    return true;
});

function locateError(line, error) {
    return new Error(`Vault Markdown line ${line + 1}: ${error.message}`, {
        cause: error,
    });
}

function atLine(line, operation) {
    try {
        return operation();
    } catch (error) {
        throw locateError(line, error);
    }
}

function lineCount(text) {
    return text.split("\n").length;
}

function padLines(original, replacement) {
    const extra = lineCount(original) - lineCount(replacement);
    if (extra < 0) throw new Error("A rewrite would add source lines.");
    return replacement + "\n".repeat(extra);
}

function applyEdits(source, edits) {
    let cursor = 0;
    const parts = [];
    for (const { start, end, value } of edits.sort(
        (a, b) => a.start - b.start,
    )) {
        if (start < cursor)
            throw new Error("Overlapping Vault source rewrites.");
        parts.push(source.slice(cursor, start), value);
        cursor = end;
    }
    return parts.join("") + source.slice(cursor);
}

function yamlDocument(content) {
    const doc = parseYaml(content);
    if (doc.errors.length || doc.warnings.length || !isMap(doc.contents)) {
        throw new Error("Expected a single valid YAML mapping.");
    }
    if (
        doc.contents.items.some(
            ({ key }) => !isScalar(key) || typeof key.value !== "string",
        )
    ) {
        throw new Error("YAML properties must have string keys.");
    }
    return doc;
}

function allowedDirective(key) {
    return (
        globalDirectives.has(key) || localDirectives.has(key.replace(/^_/, ""))
    );
}

function selectDirectives(doc, rewriteAsset, frontmatter = false) {
    const directives = {};
    for (const { key, value } of doc.contents.items) {
        const name = key.value;
        if (!(allowedDirective(name) || (frontmatter && name === "marp")))
            continue;
        if (name === "logos") {
            if (!isSeq(value) || !value.items.every((entry) => isMap(entry) && isScalar(entry.get("src", true))))
                throw new Error("Expected logos entries with a scalar src.");
            directives.logos = require("../scripts/slide-logos").logoSources(value.toJSON()).map((src) => ({
                src: rewriteAsset(src, { expectedKind: "image" }),
            }));
            continue;
        }
        if (
            value !== null &&
            !isScalar(value) &&
            !(isSeq(value) && value.items.every(isScalar))
        ) {
            throw new Error(`Unsupported value for Marp directive ${name}.`);
        }
        let directive = value?.toJSON();
        if (
            /^_?(?:style|backgroundImage)$/.test(name) &&
            typeof directive === "string"
        ) {
            directive = rewriteCss(directive, rewriteAsset);
        } else if (name === "image" && typeof directive === "string") {
            directive = rewriteAsset(directive);
        }
        if (
            /^_?(?:header|footer)$/.test(name) &&
            typeof directive === "string"
        ) {
            directive = rewriteDirectiveText(directive, rewriteAsset);
        }
        directives[name] = directive;
    }
    return directives;
}

function inlineYaml(directives) {
    return stringify(directives, {
        collectionStyle: "flow",
        lineWidth: 0,
        defaultStringType: "QUOTE_DOUBLE",
    }).trimEnd();
}

function rewriteFrontmatter(content, rewriteAsset) {
    const doc = yamlDocument(content);
    const marp = doc.get("marp", true);
    if (!isScalar(marp) || marp.value !== true) {
        throw new Error(
            "Vault presentations require marp: true in the leading YAML.",
        );
    }
    const directives = selectDirectives(doc, rewriteAsset, true);
    const block = stringify(directives, { lineWidth: 0 }).trimEnd();
    const output =
        lineCount(block) <= lineCount(content) ? block : inlineYaml(directives);
    // Metadata stays in memory for local callers. Only directives go to Marp.
    return {
        metadata: doc.toJS({ maxAliasCount: 20 }),
        content: padLines(content, output),
    };
}

function rewriteCss(css, rewriteAsset) {
    parseCss(css).walk((node) => {
        if (
            (node.type === "function" &&
                (node.value.includes("\\") ||
                    (/^(?:image|(?:-webkit-)?image-set)$/i.test(node.value) &&
                        node.nodes.some((item) => item.type === "string")))) ||
            (node.type === "word" &&
                node.value.startsWith("@") &&
                node.value.includes("\\"))
        ) {
            throw new Error(
                "Unsupported CSS resource syntax. Use a literal url().",
            );
        }
    });
    return rewriteResources(css, "css", rewriteAsset);
}

function rewriteResources(source, kind, onReference) {
    const result = rewriteReferences(source, {
        kind,
        includeLinks: true,
        onReference,
    });
    if (result.unsupported.length > 0)
        throw new Error(result.unsupported[0].message);
    return result.content;
}

function rewriteLayoutCss(css, rewriteAsset, quote) {
    const staged = new Set();
    const rewritten = rewriteCss(css, (reference, context) => {
        const target = rewriteAsset(reference, context);
        if (target !== reference) staged.add(target);
        return target;
    });
    if (quote !== '"') return rewritten;
    let output = rewritten;
    for (const target of staged) {
        output = output.replaceAll(`url("${target}")`, `url('${target}')`);
    }
    return output;
}

function rewriteLayoutMarker(token, lines, edits, rewriteAsset) {
    const sourceLine = token.content.replace(/\n$/, "");
    const command = layoutMarker(sourceLine);
    if (!command) return false;
    const { attributes, styleRange } = parseLayoutMarker(command);
    if (styleRange) {
        const commandStart = sourceLine.indexOf(command);
        if (commandStart < 0)
            throw new Error("Cannot locate layout attributes in the source.");
        const quote = command[styleRange[0] - 1];
        const value = rewriteLayoutCss(attributes.style, rewriteAsset, quote);
        if (value !== attributes.style) {
            addMappedEdit(
                lines,
                token,
                commandStart + styleRange[0],
                commandStart + styleRange[1],
                value,
                edits,
            );
        }
    }
    return true;
}

function renderComment(data, distribution, rewriteAsset) {
    let directives;
    try {
        directives = yamlDocument(data.trim());
    } catch {
        return distribution ? "" : undefined;
    }
    const selected = selectDirectives(directives, rewriteAsset);
    if (Object.keys(selected).length === 0)
        return distribution ? "" : undefined;
    if (isDeepStrictEqual(selected, directives.toJS({ maxAliasCount: 20 })))
        return undefined;
    // A directive comment can also contain private YAML. Serialize its render
    // settings alone, quoting values that would otherwise close the comment.
    const output = inlineYaml(selected).replaceAll("-->", "--\\u003e");
    return `<!-- ${output} -->`;
}

function rewriteHtml(
    html,
    distribution,
    rewriteAsset,
    kind = "html",
    block = false,
) {
    const edits = [];
    let suppressedUntil = 0;
    function visit(node, literal = false) {
        const { type, name, attribs = {}, startIndex, endIndex } = node;
        if (startIndex < suppressedUntil) return;
        if (type === "comment") {
            const raw = html.slice(startIndex, endIndex + 1);
            if (!raw.endsWith("-->")) throw new Error("Unclosed HTML comment.");
            const value = renderComment(node.data, distribution, rewriteAsset);
            if (value !== undefined) {
                let end = endIndex + 1;
                if (
                    value === "" &&
                    block &&
                    /^ {0,3}$/.test(html.slice(0, startIndex))
                ) {
                    // Marp consumes the whole final line of a leading comment.
                    const newline = html.indexOf("\n", end);
                    end = newline < 0 ? html.length : newline;
                    suppressedUntil = end;
                }
                edits.push({
                    start: startIndex,
                    end,
                    value: padLines(html.slice(startIndex, end), value),
                });
            }
            return;
        }
        if (
            kind === "svg" &&
            type === "directive" &&
            /xml-stylesheet/i.test(name)
        ) {
            throw new Error(
                "SVG stylesheet processing instructions are unsupported.",
            );
        }
        if (
            name &&
            (dynamicTags.has(name.toLowerCase()) ||
                Object.keys(attribs).some((key) =>
                    /^on[a-z]|^(?:srcdoc|background|manifest|ping)$/i.test(key),
                ))
        )
            throw new Error(
                "Unsupported active HTML or resource attribute in a Vault presentation.",
            );
        if (
            name === "link" &&
            attribs.href &&
            !/\b(?:stylesheet|icon|preload|modulepreload)\b/i.test(
                attribs.rel || "",
            )
        ) {
            throw new Error(
                "Unsupported linked resource in a Vault presentation.",
            );
        }
        const insideLiteral =
            literal || ["code", "pre", "textarea", "style"].includes(name);
        if (
            type === "text" &&
            !insideLiteral &&
            privateSyntax.test(node.data)
        ) {
            throw new Error("Obsidian syntax in raw HTML is unsupported.");
        }
        if (name === "style") {
            if (!/<\/style\s*>$/i.test(html.slice(startIndex, endIndex + 1))) {
                throw new Error("A CSS style block must be closed.");
            }
            for (const child of node.children) {
                if (child.type === "text")
                    rewriteCss(child.data, (value) => value);
            }
        }
        for (const name of [
            "style",
            "fill",
            "stroke",
            "filter",
            "clip-path",
            "mask",
            "marker-start",
            "marker-mid",
            "marker-end",
            "cursor",
        ]) {
            if (attribs[name]) rewriteCss(attribs[name], (value) => value);
        }
        for (const child of node.children || []) visit(child, insideLiteral);
    }
    visit(
        parseDocument(html, {
            xmlMode: kind === "svg",
            withStartIndices: true,
            withEndIndices: true,
        }),
    );
    return padLines(
        html,
        rewriteResources(applyEdits(html, edits), kind, rewriteAsset),
    );
}

function rewriteDirectiveText(content, rewriteAsset) {
    // Marp renders these fields as Markdown, independently of the slide body.
    return applyEdits(
        content,
        rewriteBody(content, true, rewriteAsset, { directives: true }),
    );
}

function splitInput(markdown) {
    const frontmatter = frontmatterForMarkdown(markdown);
    if (!frontmatter)
        throw new Error(
            "Vault presentations require leading YAML with marp: true.",
        );
    const openingEnd = markdown.indexOf("\n") + 1;
    return {
        header: frontmatter.content,
        prefix: markdown.slice(0, openingEnd),
        closing: markdown.slice(
            openingEnd + frontmatter.content.length,
            frontmatter.end,
        ),
        body: markdown.slice(frontmatter.end),
    };
}

function extractInternalNotes(markdown) {
    const lines = markdown.split("\n");
    const tokens = parser.parse(markdown, {});
    const internalNotes = [];
    for (const token of tokens) {
        if (token.type !== "blockquote_open") continue;
        const [start, end] = token.map;
        const quoted = /^ {0,3}>[ \t]?(.*)$/.exec(lines[start]);
        if (!quoted || !privateMarker.test(quoted[1].trimStart())) continue;
        const marker = /^\[!internal\]-(?:[ \t]+(.*))?$/i.exec(quoted[1]);
        if (token.level !== 0 || !marker) {
            throw locateError(
                start,
                new Error("Use a top-level > [!internal]- callout."),
            );
        }
        const note = [];
        for (let line = start + 1; line < end; line += 1) {
            const body = /^ {0,3}>[ \t]?(.*)$/.exec(lines[line]);
            if (!body) {
                throw locateError(
                    line,
                    new Error("Every internal callout line must start with >."),
                );
            }
            note.push(body[1]);
        }
        internalNotes.push({
            line: start + 1,
            endLine: end,
            title: marker[1] ?? "",
            markdown: note.join("\n"),
        });
        lines.fill("", start, end);
    }
    return { markdown: lines.join("\n"), internalNotes };
}

function addMappedEdit(
    lines,
    token,
    start,
    end,
    replacement,
    edits,
    firstLine = token.map?.[0],
    firstColumn = 0,
) {
    if (firstLine === undefined)
        throw new Error("Cannot locate a reference in this Markdown block.");
    const bodyLines = token.content.split("\n");
    const changes = padLines(
        token.content.slice(start, end),
        replacement,
    ).split("\n");
    let contentStart = 0;
    let line = firstLine;
    for (const text of bodyLines) {
        const column =
            lines[line]?.text.indexOf(
                text,
                line === firstLine ? firstColumn : 0,
            ) ?? -1;
        const contentEnd = contentStart + text.length;
        if (start <= contentEnd && end >= contentStart) {
            if (column < 0)
                throw new Error(
                    "Cannot locate a reference in the source line.",
                );
            const offset = lines[line].offset + column;
            edits.push({
                start: offset + Math.max(start - contentStart, 0),
                end: offset + Math.min(end - contentStart, text.length),
                value: changes.shift(),
            });
        }
        contentStart = contentEnd + 1;
        line += 1;
    }
}

function rewriteLink(child, token, rewriteAsset) {
    const { end, labelEnd, rule } = child.meta;
    const reference = child.attrGet(child.type === "image" ? "src" : "href");
    if (child.type === "link_open" && /^(?:mailto:|tel:)/i.test(reference))
        return null;
    const target = rewriteAsset(reference);
    if (target === reference) return null;
    if (rule === "autolink")
        throw new Error("Use an explicit Markdown link for a local asset.");
    if (!labelEnd)
        throw new Error(
            "Cannot locate the label of a Markdown asset reference.",
        );
    const escapedTarget = parser.utils.escapeHtml(target);
    if (token.content[labelEnd] === "(" && end > labelEnd) {
        const destination = /\S/.exec(token.content.slice(labelEnd + 1, end));
        const from = labelEnd + 1 + (destination?.index ?? 0);
        const parsed = parser.helpers.parseLinkDestination(
            token.content,
            from,
            end,
        );
        if (parsed.ok)
            return {
                start: from,
                end: parsed.pos,
                value: `<${escapedTarget}>`,
            };
    }
    const title = child.attrGet("title");
    const quoted = title
        ? ` "${title.replaceAll("\\", "\\\\").replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"`
        : "";
    return { start: labelEnd, end, value: `(<${escapedTarget}>${quoted})` };
}

const posterComment = /^<!--\s*_poster[ \t]*:[ \t]*(.*?)\s*-->$/s;
const posterMarker = /^<!--\s*_poster\s*:/;

function rewriteVideos(markdown, renderHeader, lines, videos, posters, edits, rewriteAsset, staticMedia) {
    if (!videos.length && !posters.length) return;
    const { Marp } = require("@marp-team/marp-core/full");
    const marp = new Marp({ html: true });
    const boundaries = [];
    marp.markdown.core.ruler.before("marpit_slide", "vault_video_boundaries", (state) => {
        for (const token of state.tokens) {
            if (token.type === "hr" && token.level === 0)
                boundaries.push(token.map[token.hidden ? 0 : 1]);
        }
    });
    // Use Marpit's slide separators, including those generated by headingDivider,
    // before deck-specific layout plugins interpret the projected media.
    marp.markdown.parse(renderHeader + markdown.slice(
        (renderHeader.match(/\n/g) || []).length,
    ), {});
    const bySlide = new Map();
    for (const [kind, entries] of [["video", videos], ["poster", posters]]) {
        for (const entry of entries) {
            atLine(entry.line, () => {
                const nextBoundary = boundaries.findIndex((line) => line > entry.line);
                const slide = nextBoundary < 0 ? boundaries.length : nextBoundary;
                if (!bySlide.has(slide)) bySlide.set(slide, {});
                const pair = bySlide.get(slide);
                if (pair[kind]) throw new Error(`Use only one ${kind} per slide.`);
                pair[kind] = entry;
            });
        }
    }
    for (const { video, poster } of bySlide.values()) {
        if (!video) {
            throw locateError(poster.line, new Error("_poster requires a video embed on the same slide."));
        }
        const still = poster ? atLine(poster.line, () => {
            const target = rewriteAsset(poster.reference, { wiki: true, expectedKind: "image" });
            return parser.utils.escapeHtml(target);
        }) : "";
        const posterAttribute = still ? ` poster="${still}"` : "";
        const content = staticMedia && still
            ? `<img src="${still}" alt="">`
            : `<video controls preload="none" src="${video.target}"${posterAttribute}></video>`;
        addMappedEdit(lines, video.token, 0, video.token.content.length,
            `<figure>${content}</figure>`, edits);
    }
    const projected = parser.parse(applyEdits(markdown, edits), {});
    const standaloneLines = new Set(projected
        .filter((token) => token.type === "html_block" && token.level === 0 &&
            /^<figure>(?:<video [^\n]*<\/video>|<img [^\n]*>)<\/figure>\n?$/.test(token.content))
        .map((token) => token.map[0]));
    for (const { line } of videos) {
        if (!standaloneLines.has(line)) {
            throw locateError(line, new Error("Separate a video embed from surrounding content with blank lines."));
        }
    }
}

function rewriteBody(
    markdown,
    distribution,
    rewriteAsset,
    { directives = false, renderHeader = "", staticMedia = false } = {},
) {
    let offset = 0;
    const lines = markdown.split("\n").map((text) => {
        const line = { offset, text };
        offset += text.length + 1;
        return line;
    });
    const edits = [];
    const videos = [];
    const posters = [];
    let tableLine;
    let tableColumn;
    for (const token of parser.parse(markdown, {})) {
        if (token.type === "tr_open") {
            tableLine = token.map?.[0];
            tableColumn = 0;
        }
        if (token.type === "tr_close") tableLine = undefined;
        const line = token.map?.[0] ?? tableLine;
        if (
            token.type === "hr" &&
            token.level === 0 &&
            /^-{3,}\s*$/.test(lines[line]?.text)
        ) {
            const next = frontmatterForMarkdown(
                markdown.slice(lines[line].offset),
            );
            if (
                next &&
                (/^\s*(?:marp|"marp"|'marp')\s*:/m.test(next.content) ||
                    parseYaml(next.content).has("marp"))
            ) {
                throw locateError(
                    line,
                    new Error("Only one leading Marp YAML block is supported."),
                );
            }
        }
        if (token.type === "html_block") {
            // Keep layout instructions for the renderer even in distribution.
            if (
                token.level === 0 &&
                atLine(line, () =>
                    rewriteLayoutMarker(token, lines, edits, rewriteAsset),
                )
            ) continue;
            atLine(line, () => {
                if (posterMarker.test(token.content)) {
                    const match = posterComment.exec(token.content.trimEnd());
                    if (directives || token.level !== 0 || !match?.[1].trim() ||
                        token.content.trimEnd().includes("\n")) {
                        throw new Error("Use a standalone <!-- _poster: image.jpg --> line.");
                    }
                    posters.push({ line, reference: match[1] });
                    addMappedEdit(lines, token, 0, token.content.replace(/\n$/, "").length, "", edits);
                    return;
                }
                const value = rewriteHtml(
                    token.content,
                    distribution,
                    rewriteAsset,
                    "html",
                    true,
                );
                if (value !== token.content)
                    addMappedEdit(
                        lines,
                        token,
                        0,
                        token.content.replace(/\n$/, "").length,
                        value.replace(/\n$/, ""),
                        edits,
                    );
            });
        }
        if (token.type !== "inline") continue;
        // Vault-only shorthand. Ordinary decks retain the GFM uppercase rule.
        if (line !== undefined && /^ {0,3}>[ \t]*\[!/.test(lines[line].text)) {
            const alert = /^\[!(note|tip|important|warning|caution)\](?=[ \t]*(?:\n|$))/i.exec(token.content);
            if (alert && alert[0] !== alert[0].toUpperCase())
                addMappedEdit(lines, token, 0, alert[0].length, alert[0].toUpperCase(), edits);
        }
        const column =
            tableLine === undefined
                ? 0
                : lines[tableLine].text.indexOf(token.content, tableColumn);
        if (column >= 0) tableColumn = column + token.content.length;
        for (const child of token.children) {
            if (!child.meta) continue;
            const { start, end } = child.meta;
            atLine(
                (line ?? 0) + lineCount(token.content.slice(0, start)) - 1,
                () => {
                    let change;
                    if (child.type === "vault_wiki") {
                        const match = wikiEmbed.exec(child.content);
                        if (!match || directives) {
                            throw new Error(
                                "Unsupported Obsidian syntax. Use a top-level > [!internal]- callout or a resolved media embed.",
                            );
                        }
                        const [, ref, width, height] = match;
                        const target = rewriteAsset(ref, { wiki: true });
                        const staged = parser.utils.escapeHtml(target);
                        if (mediaKind(target.split(/[?#]/, 1)[0]) === "video") {
                            if (tableLine !== undefined || token.level !== 1 ||
                                child.content !== token.content || width ||
                                lines[line]?.text.trim() !== child.content) {
                                throw new Error("Use a standalone video embed without dimensions.");
                            }
                            videos.push({ line, token, target: staged });
                            return;
                        }
                        const label = [
                            width && `width:${width}px`,
                            height && `height:${height}px`,
                        ]
                            .filter(Boolean)
                            .join(" ");
                        change = {
                            start,
                            end,
                            value: `![${label}](<${staged}>)`,
                        };
                    } else if (child.type === "html_inline") {
                        if (posterMarker.test(child.content))
                            throw new Error("Use a standalone <!-- _poster: image.jpg --> line.");
                        const value = rewriteHtml(
                            child.content,
                            distribution,
                            rewriteAsset,
                        );
                        if (value !== child.content)
                            change = { start, end, value };
                    } else if (child.type === "vault_broken_image") {
                        throw new Error(
                            "Malformed Markdown image or undefined image reference.",
                        );
                    } else if (
                        child.type === "image" ||
                        child.type === "link_open"
                    ) {
                        if (
                            child.children?.some(
                                (item) => item.type === "vault_wiki",
                            )
                        ) {
                            throw new Error(
                                "Obsidian syntax in an image label is unsupported.",
                            );
                        }
                        change = rewriteLink(child, token, rewriteAsset);
                    }
                    if (change) {
                        if (column < 0)
                            throw new Error(
                                "Cannot locate this Markdown table cell in the source.",
                            );
                        addMappedEdit(
                            lines,
                            token,
                            change.start,
                            change.end,
                            change.value,
                            edits,
                            line,
                            column,
                        );
                    }
                },
            );
        }
    }
    rewriteVideos(markdown, renderHeader, lines, videos, posters, edits, rewriteAsset, staticMedia);
    return edits;
}

module.exports = {
    applyEdits,
    extractInternalNotes,
    rewriteBody,
    rewriteCss,
    rewriteFrontmatter,
    rewriteHtml,
    splitInput,
};
