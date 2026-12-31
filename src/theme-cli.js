const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
    registry,
    paths,
    valid,
    reserved,
    loadTheme,
} = require("./theme-registry");

function run([command, name, ...extra]) {
    const themes = registry();
    if (command === "list" && !name) {
        for (const item of themes.values())
            console.log(item.name + "\t" + item.source);
        return;
    }
    if (!name || !valid.test(name) || reserved.has(name) || extra.length)
        throw new Error(
            "Usage: marpx theme list | new|preview|validate <name>",
        );
    if (command === "new") {
        const [parent] = paths();
        if (!parent || themes.has(name))
            throw new Error(
                "No writable theme root or duplicate name: " + name,
            );
        fs.mkdirSync(parent, { recursive: true });
        const dir = path.join(parent, name);
        fs.mkdirSync(dir);
        for (const part of ["assets", "masters", "components"])
            fs.mkdirSync(path.join(dir, part));
        const write = (p, data) =>
            fs.writeFileSync(path.join(dir, p), data, { flag: "wx" });
        write(
            "DESIGN.md",
            "---\nbase: lab\nfigures:\n  d2Theme: 0\n---\n# " +
                name +
                "\n",
        );
        write(
            "theme.css",
            '@import "masters/normal.css";\n@import "components/table.css";\n',
        );
        write(
            "masters/normal.css",
            "section.normal > h2 { border-bottom: 2px solid currentColor; }\n",
        );
        write(
            "components/table.css",
            "section .body th { font-weight: 700; }\n",
        );
        write(
            "example.md",
            fs
                .readFileSync(
                    path.join(__dirname, "../template/theme-example.md"),
                    "utf8",
                )
                .replace("theme: lab", "theme: " + name),
        );
        console.log(dir);
        return;
    }
    if (!["preview", "validate"].includes(command))
        throw new Error("Unknown theme command.");
    const item = loadTheme(name, themes);
    const example = path.join(item.dir, "example.md");
    const deck = fs.existsSync(example)
        ? example
        : path.join(__dirname, "../fixtures", name + "-slide.md");
    if (
        require("./canvas-size").readFrontmatterValue(
            fs.readFileSync(deck, "utf8"),
            "theme",
        ) !== name
    )
        throw new Error("Example must select theme: " + name);
    const child = spawnSync(
        process.execPath,
        [
            path.join(__dirname, "../bin/marpx.js"),
            deck,
            ...(command === "validate" ? ["-v", "--strict"] : ["--overview"]),
        ],
        { stdio: "inherit" },
    );
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
}
module.exports = { run };
