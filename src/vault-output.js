const fs = require("node:fs");
const path = require("node:path");
const { assertOutsideVault } = require("./vault-stage");

function assertSafeReport(root, report) {
    const screenshots = path.join(report, "screenshots");
    assertOutsideVault(root, report);
    assertOutsideVault(root, screenshots);
    const files = [
        path.join(report, "report.md"),
        path.join(report, "report.json"),
    ];
    if (fs.existsSync(screenshots)) {
        files.push(
            ...fs
                .readdirSync(screenshots)
                .filter((name) => /^slide-\d+\.png$/.test(name))
                .map((name) => path.join(screenshots, name)),
        );
    }
    for (const file of files) {
        assertOutsideVault(root, file);
        if (fs.statSync(file, { throwIfNoEntry: false })?.nlink > 1)
            throw new Error(
                "Vault mode refuses to overwrite a hard-linked report file.",
            );
    }
}

function publishVaultFile(root, source, destination, data) {
    assertOutsideVault(root, destination);
    publishFile(source, destination, data);
}

function publishFile(source, destination, data) {
    const parent = path.dirname(destination);
    fs.mkdirSync(parent, { recursive: true });
    const temporary = fs.mkdtempSync(path.join(parent, ".marpx-output-"));
    try {
        const file = path.join(temporary, "output");
        if (data === undefined) fs.copyFileSync(source, file);
        else fs.writeFileSync(file, data);
        fs.renameSync(file, destination);
    } finally {
        fs.rmSync(temporary, { recursive: true, force: true });
    }
}

function exportVaultFiles({ stage, root, output, mode, extension }) {
    const generated = path.join(stage.runtimeDirectory, "render-output");
    fs.mkdirSync(generated);
    const renderOutput = path.join(generated, `render.${extension}`);
    return {
        renderOutput,
        publish() {
            if (mode === "html") {
                const { standaloneVaultHtml } = require("./vault-render");
                const html = standaloneVaultHtml(
                    fs.readFileSync(renderOutput, "utf8"),
                    stage,
                );
                publishVaultFile(root, renderOutput, output, html);
                return [output];
            }
            if (mode !== "images") {
                publishVaultFile(root, renderOutput, output);
                return [output];
            }
            const base = path.basename(output, path.extname(output));
            const images = fs.readdirSync(generated).sort();
            if (images.length === 0)
                throw new Error("Marp did not generate any slide images.");
            const files = images.map((name) => {
                const suffix = /^render(\.\d+)?\.[a-z]+$/.exec(name);
                if (!suffix)
                    throw new Error(
                        "Marp generated an unexpected slide image name.",
                    );
                const target = path.join(
                    path.dirname(output),
                    base +
                        (suffix[1] ?? "") +
                        (path.extname(output) || `.${extension}`),
                );
                assertOutsideVault(root, target);
                return { source: path.join(generated, name), target };
            });
            for (const { source, target } of files)
                publishVaultFile(root, source, target);
            return files.map(({ target }) => target);
        },
    };
}

module.exports = { assertSafeReport, exportVaultFiles, publishFile, publishVaultFile };
