const { parseDocument } = require("htmlparser2");
const { bodyGroups } = require("./scroll-slides-plugin");

function fail(token, message) {
    const line = token.map?.[0];
    throw new Error(
        `Markdown layout${line === undefined ? "" : ` at line ${line + 1}`}: ${message}`,
    );
}

function marker(token) {
    return token?.type === "marpagent_marker" ? token.content : undefined;
}

function media(group) {
    const token = group?.[0];
    if (!token) return false;
    if (token.type === "marpagent_columns_open") return true;
    if (token.type === "fence")
        return /^(?:d2|vega-lite)(?:\s|$)/.test(token.info.trim());
    const inline = group[1]?.children;
    if (
        token.type === "paragraph_open" &&
        inline?.length === 1 &&
        inline[0].type === "image"
    )
        return true;
    const html =
        token.type === "html_block"
            ? group.map((part) => part.content).join("")
            : token.type === "paragraph_open" &&
                inline?.every((part) =>
                    ["html_inline", "text", "softbreak"].includes(part.type),
                )
              ? group[1].content
              : "";
    if (
        /^<figure>(?:<video [^\n]*<\/video>|<img [^\n]*>)<\/figure>\s*$/.test(
            html,
        )
    )
        return true;
    if (!/^\s*<video\b/i.test(html)) return false;
    const nodes = parseDocument(html).children.filter(
        (node) => node.type !== "text" || node.data.trim(),
    );
    return nodes.length === 1 && nodes[0].name === "video";
}

function layout(tokens, Token) {
    function wrap(name, tag, classes, groups, attributes = {}) {
        const open = new Token(`marpagent_${name}_open`, tag, 1);
        const close = new Token(`marpagent_${name}_close`, tag, -1);
        open.block = close.block = true;
        open.attrSet("class", classes);
        for (const [key, value] of Object.entries(attributes))
            open.attrSet(key, value);
        return [open, ...groups.flat(), close];
    }

    function captions(groups) {
        const output = [];
        for (let i = 0; i < groups.length; i++) {
            const group = groups[i];
            if (marker(group[0]) !== "caption") {
                output.push(group);
                continue;
            }
            const paragraph = groups[i + 1];
            const table = groups[i + 2];
            const previous = output.at(-1);
            const belowMedia = media(previous);
            const aboveTable = table?.[0].type === "table_open";
            if (paragraph?.[0].type !== "paragraph_open" || media(paragraph))
                fail(
                    group[0],
                    "caption requires a following Markdown text paragraph",
                );
            if (belowMedia === aboveTable)
                fail(
                    group[0],
                    belowMedia
                        ? "caption is ambiguous between media and table"
                        : "caption requires adjacent media or a following Markdown table",
                );
            if (belowMedia) {
                paragraph[0].type = "marpagent_caption_open";
                paragraph[0].tag = paragraph.at(-1).tag = "figcaption";
                paragraph.at(-1).type = "marpagent_caption_close";
                paragraph[0].attrJoin("class", "marpagent-caption");
                output.pop();
                // The Vault stage wraps videos for block parsing. Reuse the new
                // captioned figure instead of nesting two competing flex boxes.
                if (
                    previous[0].type === "html_block" &&
                    previous[0].content.startsWith("<figure>")
                ) {
                    previous[0].content = previous[0].content.replace(
                        /^<figure>|<\/figure>\s*$/g,
                        "",
                    );
                }
                const image = previous[1]?.children?.[0]?.type === "image";
                const fluid = image || previous[0].type === "html_block";
                const classes =
                    "marpagent-captioned-media" +
                    (fluid ? "" : " figure-natural");
                output.push(
                    wrap("captioned_media", "figure", classes, [
                        image ? [previous[1]] : previous,
                        paragraph,
                    ]),
                );
            } else {
                paragraph[0].attrJoin("class", "marpagent-caption");
                output.push(
                    wrap(
                        "captioned_table",
                        "div",
                        "marpagent-captioned-table",
                        [paragraph, table],
                    ),
                );
            }
            i += belowMedia ? 1 : 2;
        }
        return output;
    }

    const root = { groups: [] };
    const stack = [root];
    let columns;
    function finishBlock() {
        const frame = stack.pop();
        if (!frame.groups.length)
            fail(frame.token, `empty ${frame.kind} block`);
        stack
            .at(-1)
            .groups.push(
                wrap(frame.kind, "div", frame.classes, captions(frame.groups)),
            );
    }

    for (const group of bodyGroups(tokens, Token)) {
        const token = group[0];
        const command = marker(token);
        const frame = stack.at(-1);
        if (command === undefined) {
            const nested = group.find((part) => marker(part) !== undefined);
            if (nested)
                fail(nested, "layout markers must be at slide block level");
            frame.groups.push(group);
        } else if (command === "caption") {
            frame.groups.push(group);
        } else if (/^columns(?:\s|:|$)/.test(command)) {
            if (columns) fail(token, "nested columns are not supported");
            const spec = /^columns(?:\s*:\s*(\d+(?:\s*:\s*\d+)*))?$/.exec(
                command,
            );
            const ratios = spec?.[1]?.split(":").map(Number);
            if (
                !spec ||
                ratios?.some(
                    (ratio) => !Number.isSafeInteger(ratio) || ratio <= 0,
                )
            )
                fail(
                    token,
                    "expected columns or columns: positive integer ratios",
                );
            columns = { token, ratios, cells: [] };
            stack.push({ kind: "column", token, groups: [] });
        } else if (command === "column" || command === "/columns") {
            if (!columns) fail(token, `unexpected ${command}`);
            if (frame.implicit) finishBlock();
            const cell = stack.at(-1);
            if (cell.kind !== "column")
                fail(cell.token, `unclosed ${cell.kind} block`);
            if (!cell.groups.length) fail(token, "empty column");
            columns.cells.push(
                wrap(
                    "column",
                    "div",
                    "marpagent-column",
                    captions(cell.groups),
                ),
            );
            stack.pop();
            if (command === "column") {
                stack.push({ kind: "column", token, groups: [] });
            } else {
                const { cells, ratios } = columns;
                if (
                    cells.length < 2 ||
                    (ratios && ratios.length !== cells.length)
                )
                    fail(
                        token,
                        "expected at least two columns and one ratio per column",
                    );
                const tracks = (ratios || cells.map(() => 1))
                    .map((ratio) => `minmax(0, ${ratio}fr)`)
                    .join(" ");
                stack.at(-1).groups.push(
                    wrap("columns", "div", "marpagent-columns", cells, {
                        style: `--marpagent-column-tracks: ${tracks}`,
                    }),
                );
                columns = undefined;
            }
        } else if (command === "/align" || command === "/text") {
            if (frame.kind !== command.slice(1))
                fail(token, `unexpected ${command}`);
            finishBlock();
        } else {
            const spec =
                /^(align|text)\s*:\s*(left|center|right)(?:\s+(top|middle|bottom))?$/.exec(
                    command,
                );
            if (!spec || (spec[1] === "text" && spec[3]))
                fail(token, `invalid layout marker "${command}"`);
            const [, kind, horizontal, vertical = "top"] = spec;
            const classes =
                kind === "align"
                    ? `marpagent-align marpagent-align-${horizontal} marpagent-align-${vertical}`
                    : `marpagent-text-${horizontal}`;
            const implicit =
                kind === "align" &&
                frame.kind === "column" &&
                !frame.groups.length;
            stack.push({ kind, classes, token, implicit, groups: [] });
        }
    }

    const frame = stack.at(-1);
    if (frame !== root)
        fail(
            frame.kind === "column" ? columns.token : frame.token,
            `unclosed ${frame.kind === "column" ? "columns" : frame.kind} block`,
        );
    return captions(root.groups).flat();
}

module.exports = function markdownLayoutPlugin(md) {
    md.core.ruler.before(
        "marpagent_auto_body",
        "marpagent_markdown_layout",
        (state) => {
            if (state.inlineMode) return;
            const output = [];
            let start = 0;
            for (let i = 0; i < state.tokens.length; i++) {
                const token = state.tokens[i];
                if (token.type === "marpit_slide_open") {
                    output.push(...state.tokens.slice(start, i + 1));
                    start = i + 1;
                } else if (token.type === "marpit_slide_close") {
                    const slide = state.tokens.slice(start, i);
                    output.push(
                        ...(slide.some((t) => marker(t) !== undefined)
                            ? layout(slide, state.Token)
                            : slide),
                        token,
                    );
                    start = i + 1;
                }
            }
            state.tokens = [...output, ...state.tokens.slice(start)];
        },
    );
};
