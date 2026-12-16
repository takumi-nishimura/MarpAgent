// Only reserve whole lines. Inline comments, quoted examples, code and
// ordinary presenter notes must continue to follow the Marpit grammar.
const marker =
    /^ {0,3}<!--[ \t]*(columns(?:[ \t]*:[^<>\r\n]*)?|column|\/columns|(?:align|text)[ \t]*:[^<>\r\n]*|\/align|\/text|caption)[ \t]*-->[ \t]*$/;

function layoutMarker(line) {
    return marker.exec(line)?.[1].trim();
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

module.exports = { layoutMarker, layoutMarkersPlugin };
