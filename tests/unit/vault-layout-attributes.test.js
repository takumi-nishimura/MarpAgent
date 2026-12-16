const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { layoutMarker, parseLayoutMarker } = require("../../src/layout-markers");
const { prepareVaultInput } = require("../../src/vault-input");

function fixture(t) {
    const root = fs.mkdtempSync(
        path.join(fs.realpathSync(os.tmpdir()), "marp-vault-layout-"),
    );
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const source = path.join(root, "Writing", "talk.md");
    fs.mkdirSync(path.dirname(source), { recursive: true });

    function file(relative, content = "fixture") {
        const absolute = path.join(root, relative);
        fs.mkdirSync(path.dirname(absolute), { recursive: true });
        fs.writeFileSync(absolute, content);
        return absolute;
    }

    return { root, source, file };
}

function prepare(options, body, distribution = false) {
    return prepareVaultInput({
        ...options,
        markdown: "---\nmarp: true\n---\n" + body,
        distribution,
    });
}

test("rewrites layout attribute CSS and preserves the markers in distribution", (t) => {
    const options = fixture(t);
    options.file("Writing/plot.png");
    const body = [
        "## Results",
        "",
        '<!-- class="hero" style="background-image:url(\'plot.png\');" -->',
        "Evidence",
        "",
        "<!-- div style=\"background-image: url('plot.png');\" -->",
        "Grouped",
        "",
        "<!-- /div -->",
        "",
        "<!-- columns: 2:3 style=\"gap: 36px; background-image: url('plot.png');\" -->",
        "Left",
        "",
        "<!-- column style=\"background-image: url('plot.png');\" -->",
        "Right",
        "",
        "<!-- /columns -->",
    ].join("\n");

    const local = prepare(options, body);
    const distribution = prepare(options, body, true);
    for (const output of [local, distribution]) {
        assert.equal(output.assets.length, 1);
        const target = output.assets[0].target;
        assert.match(target, /^assets\/vault\/[a-f0-9]{64}\.png$/);
        assert.ok(
            output.markdown.includes(
                `<!-- class="hero" style="background-image:url('${target}');" -->`,
            ),
        );
        assert.ok(
            output.markdown.includes(
                `<!-- div style="background-image: url('${target}');" -->`,
            ),
        );
        assert.ok(
            output.markdown.includes(
                `<!-- columns: 2:3 style="gap: 36px; background-image: url('${target}');" -->`,
            ),
        );
        assert.ok(
            output.markdown.includes(
                `<!-- column style="background-image: url('${target}');" -->`,
            ),
        );
        assert.ok(output.markdown.includes("<!-- /div -->"));
        assert.ok(output.markdown.includes("<!-- /columns -->"));
    }

    const markers = distribution.markdown
        .split("\n")
        .map((line) => layoutMarker(line))
        .filter(Boolean)
        .map((command) => parseLayoutMarker(command));
    const styles = markers
        .map(({ attributes }) => attributes.style)
        .filter(Boolean);
    assert.equal(styles.length, 4);
    for (const style of styles) {
        assert.ok(style.includes(distribution.assets[0].target));
        assert.ok(!style.includes("plot.png"));
    }
});

test("rejects private, missing and outside-Vault local CSS references with source lines", (t) => {
    const options = fixture(t);
    options.file("Writing/private/secret.png");
    const cases = [
        [
            '<!-- class="x" style="background-image:url(\'private/secret.png\');" -->',
            /private or ignored/,
        ],
        [
            "<!-- div style=\"background-image:url('missing.png');\" -->",
            /does not exist/,
        ],
        [
            "<!-- columns: 2:3 style=\"background-image:url('../../outside.png');\" -->",
            /escapes the selected Vault/,
        ],
        [
            "<!-- column style=\"background-image:url('/etc/passwd');\" -->",
            /relative Vault path/,
        ],
    ];
    for (const [comment, message] of cases) {
        assert.throws(
            () => prepare(options, `## Slide\n\n${comment}`),
            (error) =>
                error.message.includes("Vault Markdown line 6:") &&
                message.test(error.message),
            comment,
        );
    }
});

test("reports malformed layout attributes and CSS on the marker line", (t) => {
    const options = fixture(t);
    for (const comment of [
        "<!-- class=x -->",
        '<!-- class="x" style="color" -->',
        '<!-- columns: 2:3 style="--marpagent-column-tracks: none" -->',
    ]) {
        assert.throws(
            () => prepare(options, `## Slide\n\n${comment}`),
            /Vault Markdown line 6:/,
            comment,
        );
    }
});

test("keeps code examples and internal notes literal", (t) => {
    const options = fixture(t);
    const example =
        '<!-- class="x" style="background-image:url(\'missing.png\');" -->';
    const body = [
        "## Examples",
        "",
        "```md",
        example,
        "```",
        "",
        `\`${example}\``,
        "",
        "> [!internal]- implementation note",
        `> ${example}`,
    ].join("\n");

    const output = prepare(options, body, true);
    assert.equal(output.assets.length, 0);
    assert.ok(output.markdown.includes(`\`\`\`md\n${example}\n\`\`\``));
    assert.ok(output.markdown.includes(`\`${example}\``));
    assert.deepEqual(output.internalNotes, [
        {
            line: 12,
            endLine: 13,
            title: "implementation note",
            markdown: example,
        },
    ]);
});
