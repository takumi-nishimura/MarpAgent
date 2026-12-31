// Keep the ordered image list out of Marpit's CSS and data attributes.
function logoSources(value) {
    if (!Array.isArray(value)) throw new Error("logos must be a list of { src } entries.");
    return value.map((item) => {
        const src = item?.src;
        if (typeof src !== "string" || !src.trim() || /[\x00-\x1f]/.test(src)) {
            throw new Error("Each logos entry requires a non-empty src.");
        }
        return src.trim();
    });
}

function slideLogos(md) {
    const globals = md.marpit.customDirectives.global;
    globals.logos = (value) => ({ logos: logoSources(value) });
    globals.logoDisplay = (value) => {
        if (!["all", "none", "cover", "cover-close"].includes(value))
            throw new Error("logoDisplay must be all, none, cover or cover-close.");
        return { logoDisplay: value };
    };
    md.core.ruler.push("marpagent_logos", (state) => {
        if (state.inlineMode) return;
        const slides = state.tokens.filter((t) => t.type === "marpit_slide_open");
        let slide, headerEnd;
        const output = [];
        for (const token of state.tokens) {
            if (token.type === "marpit_slide_open") {
                slide = token;
                headerEnd = undefined;
            }
            if (token.type === "marpit_header_close") headerEnd = output.length;
            if (token.type === "marpit_slide_close" && slide) {
                const { logos, logoDisplay = "all" } = slide.meta.marpitDirectives;
                const title = (slide.attrGet("class") || "").split(/\s+/).includes("title");
                const show = logoDisplay === "all" || (logoDisplay !== "none" &&
                    (title || (logoDisplay === "cover-close" && slide === slides.at(-1))));
                if (!show || logos) slide.attrSet("data-logo-mode", show && logos.length ? "images" : "off");
                if (show && logos?.length) {
                    const row = new state.Token("html_block", "", 0);
                    const images = logos.map((src) => {
                        if (!md.validateLink(src)) throw new Error("Invalid logo image URL.");
                        return '<img alt="" src="' + md.utils.escapeHtml(src) + '">';
                    });
                    row.content = '<div class="brand-row" aria-hidden="true">' + images.join("") + '</div>\n';
                    if (!title && headerEnd !== undefined && slide.attrGet("data-marpagent-auto-body"))
                        output.splice(headerEnd, 0, row);
                    else output.push(row);
                }
                slide = undefined;
            }
            output.push(token);
        }
        state.tokens = output;
    });
}
module.exports = { slideLogos, logoSources };
