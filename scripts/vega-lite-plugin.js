const { renderVegaLiteSync } = require("../src/vega-lite-render");

const VEGA_LITE_CSS = `
section .vega-lite-chart { display:flex; justify-content:center; width:100%; min-width:0; margin:0.5em 0; }
section .vega-lite-chart > svg { display:block; max-width:100%; height:auto; max-height:var(--vega-lite-max-height, 470px); }
section:has(> .paper-header) .vega-lite-chart > svg { max-height:var(--vega-lite-max-height, none); }
`;

function marpVegaLitePlugin(md) {
    const fence = md.renderer.rules.fence;
    // Marpit removes hidden slides before rendering. Parse-only callers never
    // invoke fence renderers, so they never start a worker.
    md.renderer.rules.fence = (tokens, index, options, env, self) => {
        const token = tokens[index];
        const info = token.info.trim();
        if (!/^vega-lite(?:\s|$)/.test(info))
            return fence(tokens, index, options, env, self);
        const line = (token.map?.[0] ?? 0) + 1;
        try {
            if (info !== "vega-lite")
                throw new Error("フェンスの引数には対応していません．");
            const svg = renderVegaLiteSync(
                token.content,
                `line-${line}-block-${index}`,
                md.plotStyle,
            );
            return `<div class="vega-lite-chart" data-marpagent-vega-lite="true">${svg}</div>\n`;
        } catch (cause) {
            const detail = String(cause.message)
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 500);
            const error = new Error(
                `Vega-Lite（Markdown ${line} 行目）．${detail}`,
                { cause },
            );
            error.code = "VEGA_LITE_RENDER_FAILED";
            error.line = line;
            throw error;
        }
    };
}

module.exports = marpVegaLitePlugin;
module.exports.VEGA_LITE_CSS = VEGA_LITE_CSS;
