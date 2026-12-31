const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parse } = require("yaml");
const postcss = require("postcss");
const values = require("postcss-value-parser");
const { getFrontmatterBlock } = require("./canvas-size");

const root = path.resolve(__dirname, "..");
const valid = /^[a-z][a-z0-9-]*$/;
const reserved = new Set(["default", "gaia", "uncover", "all"]);
const file = (p) => fs.readFileSync(p, "utf8");

function paths() {
    const home =
        process.env.MARP_AGENT_CONFIG_HOME ||
        path.join(os.homedir(), ".config/marpagent");
    const config = path.join(home, "config.yaml");
    const dirs = fs.existsSync(config)
        ? parse(file(config))?.themePaths
        : undefined;
    if (dirs === undefined) return [path.resolve(home, "themes")];
    if (
        !Array.isArray(dirs) ||
        !dirs.every((d) => typeof d === "string" && d.trim())
    )
        throw new Error("themePaths must be a list of directories.");
    return [
        ...new Set(
            dirs.map((d) =>
                d.startsWith("~/")
                    ? path.resolve(os.homedir(), d.slice(2))
                    : path.resolve(home, d),
            ),
        ),
    ];
}

function registry() {
    const all = new Map();
    const compiled = path.join(root, "themes");
    for (const css of fs.readdirSync(compiled).sort()) {
        if (!/^[a-z][a-z0-9-]*\.css$/.test(css)) continue;
        const name = css.slice(0, -4);
        all.set(name, {
            name,
            source: "built-in",
            css: path.join(compiled, css),
            dir: path.join(root, "designs", name),
        });
    }
    for (const [source, dir] of [
        ["built-in", path.join(root, "themes", "packages")],
        ...paths().map((p) => ["user", p]),
    ]) {
        if (!fs.existsSync(dir)) continue;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const name = entry.name;
            const folder = path.join(dir, name);
            if (
                !entry.isDirectory() ||
                !fs.existsSync(path.join(folder, "theme.css"))
            )
                continue;
            if (!valid.test(name) || reserved.has(name) || all.has(name))
                throw new Error("Invalid or duplicate theme: " + name);
            all.set(name, { name, source, dir: folder });
        }
    }
    return all;
}

// Only local package files may be imported or embedded.
function local(dir, relative) {
    const target = fs.realpathSync(path.resolve(dir, relative));
    const rel = path.relative(fs.realpathSync(dir), target);
    if (rel.startsWith("..") || path.isAbsolute(rel))
        throw new Error("Outside theme package: " + relative);
    return target;
}

function styles(dir, entry, stack = []) {
    const target = local(dir, entry);
    if (stack.includes(target))
        throw new Error("Circular theme import: " + entry);
    const css = postcss.parse(file(target), { from: target });
    css.walkAtRules(/^import$/i, (rule) => {
        const match = /^["']([^"']+\.css)["']$/.exec(rule.params);
        if (!match) throw new Error("Use quoted local CSS imports.");
        rule.replaceWith(
            styles(dir, path.resolve(path.dirname(target), match[1]), [
                ...stack,
                target,
            ]),
        );
    });
    css.walkDecls((decl) => {
        const parsed = values(decl.value);
        parsed.walk((v) => {
            if (v.type !== "function" || v.value.toLowerCase() !== "url")
                return;
            const ref = v.nodes[0]?.value;
            if (!ref || ref.startsWith("#") || ref.startsWith("data:"))
                return false;
            const mime = new Map([
                [".svg", "svg+xml"],
                [".png", "png"],
                [".jpg", "jpeg"],
                [".jpeg", "jpeg"],
                [".webp", "webp"],
            ]).get(path.extname(ref).toLowerCase());
            if (!mime) throw new Error("Unsupported theme asset: " + ref);
            const bytes = fs.readFileSync(
                local(dir, path.resolve(path.dirname(target), ref)),
            );
            v.nodes = [
                {
                    type: "word",
                    value:
                        "data:image/" +
                        mime +
                        ";base64," +
                        bytes.toString("base64"),
                },
            ];
            return false;
        });
        decl.value = parsed.toString();
    });
    return css;
}

function loadTheme(name, all = registry()) {
    const item = all.get(name);
    if (!item)
        throw new Error('Unknown theme "' + name + '". Run marpx theme list.');
    const { dir } = item;
    const design = path.join(dir, "DESIGN.md");
    const spec = fs.existsSync(design)
        ? parse(getFrontmatterBlock(file(local(dir, "DESIGN.md")))) || {}
        : {};
    let css;
    if (item.css) css = file(item.css);
    else {
        const own = styles(dir, "theme.css").toString();
        if (spec.base) {
            const base = all.get(spec.base);
            if (!base?.css || /@theme\s/.test(own))
                throw new Error(
                    "Use a compiled base and omit @theme in overrides.",
                );
            css =
                file(base.css).replace(
                    "@theme " + spec.base,
                    "@theme " + name,
                ) +
                "\n" +
                own;
        } else css = own;
    }
    if (css.match(/@theme\s+([^\s*]+)/)?.[1] !== name || !valid.test(name))
        throw new Error("Missing @theme " + name);
    const figures = spec.figures || {};
    if (
        figures.d2Theme !== undefined &&
        (!Number.isSafeInteger(figures.d2Theme) || figures.d2Theme < 0)
    )
        throw new Error("Invalid d2Theme.");
    return { ...item, css, figures };
}
module.exports = { registry, loadTheme, paths, valid, reserved };
