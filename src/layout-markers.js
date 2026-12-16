const css = require("css-tree");

// Reserve only standalone layout comments. Keep Marp class: and style:
// directives, presenter notes and inline HTML on their normal paths.
const marker = /^ {0,3}<!--[ \t]*([^<>\r\n]*?)[ \t]*-->[ \t]*$/;
const control =
    /^(?:columns(?:[ \t]*:.*)?|column|\/columns|(?:align|text)[ \t]*:.*|\/align|\/text|caption|div|\/div)$/;
const withAttributes = /^(?:class|style)[ \t]*=/;
const namedAttribute = /^(?:div|column|columns)[ \t]+[\w-]+[ \t]*=/;

function layoutMarker(line) {
    const source = marker.exec(line)?.[1];
    if (
        source &&
        (control.test(source) ||
            withAttributes.test(source) ||
            namedAttribute.test(source))
    )
        return source;
}

function validateStyle(value) {
    const declarations = css.parse(value, {
        context: "declarationList",
        onParseError(error) {
            throw error;
        },
    });
    if (declarations.children.isEmpty) throw new Error("empty style");
    for (const item of declarations.children) {
        if (item.type !== "Declaration" || !css.generate(item.value).trim())
            throw new Error("expected CSS declarations");
        if (item.property === "--marpagent-column-tracks")
            throw new Error("column tracks are controlled by columns ratios");
    }
}

// Offsets refer to the unmodified comment body, so Vault staging can
// replace only the CSS value without reserializing quotes or whitespace.
function parseLayoutMarker(source) {
    const attributes = {};
    let styleRange;
    const prefix =
        /^(columns(?:[ \t]*:[ \t]*\d+(?:[ \t]*:[ \t]*\d+)*)?|column|div)(?=[ \t]|$)/.exec(
            source,
        );
    if (!prefix && !withAttributes.test(source))
        return { command: source, attributes };
    const command = prefix?.[1] ?? "attributes";
    let offset = prefix?.[0].length ?? 0;
    const attribute = /([\w-]+)[ \t]*=[ \t]*(?:"([^"]*)"|'([^']*)')/y;
    while (offset < source.length) {
        if (offset && !/[ \t]/.test(source[offset]))
            throw new Error("separate attributes with spaces");
        while (/[ \t]/.test(source[offset])) offset++;
        attribute.lastIndex = offset;
        const match = attribute.exec(source);
        if (!match) throw new Error("expected quoted class or style attribute");
        const [, name, double, single] = match;
        if (name !== "class" && name !== "style")
            throw new Error("only class and style attributes are supported");
        if (Object.hasOwn(attributes, name))
            throw new Error("duplicate " + name + " attribute");
        const value = double ?? single;
        if (!value.trim()) throw new Error("empty " + name + " attribute");
        offset = attribute.lastIndex;
        if (name === "style") {
            validateStyle(value);
            styleRange = [offset - 1 - value.length, offset - 1];
        }
        attributes[name] = value;
    }
    return { command, attributes, styleRange };
}

function layoutMarkersPlugin(md) {
    md.block.ruler.before(
        "marpit_comment",
        "marpagent_marker",
        (state, line, end, silent) => {
            if (state.level !== 0 || state.sCount[line] >= 4) return false;
            const content = layoutMarker(
                state.src.slice(state.bMarks[line], state.eMarks[line]),
            );
            if (!content) return false;
            if (silent) return true;
            const token = state.push("marpagent_marker", "", 0);
            token.block = true;
            token.content = content;
            token.map = [line, line + 1];
            state.line = line + 1;
            return true;
        },
    );
}

module.exports = { layoutMarker, parseLayoutMarker, layoutMarkersPlugin };
