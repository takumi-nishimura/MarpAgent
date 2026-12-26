const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createThemeRepo } = require("./helpers/theme-repo");
const { runProcess } = require("../helpers/process-group");

test("building one theme refreshes scoped choices from another built-in design", async (t) => {
  const root = createThemeRepo({
    paths: ["bin", "scripts", "src", "themes/src", "designs/folio", ".mise.toml"],
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const design = path.join(root, "designs/folio/DESIGN.md");
  const original = fs.readFileSync(design, "utf8");
  const changed = original.replace(/(slide-heading:\s+fontSize: )\d+px/, (_, prefix) => prefix + "49px");
  assert.notEqual(changed, original);
  fs.writeFileSync(design, changed);
  const build = await runProcess(process.execPath, ["bin/marpx.js", "--theme", "lab"], { cwd: root });
  assert.equal(build.status, 0, build.stderr);
  const css = fs.readFileSync(path.join(root, "themes/lab.css"), "utf8");
  assert.match(css, /section\.type-folio[^{}]+\{[^}]*--text-slide-heading: 49px;/);
  assert.match(css, /section\.type-lab[^{}]+\{[^}]*--text-slide-heading: 44px;/);
  assert.equal(fs.existsSync(path.join(root, "themes/folio.css")), false);
});

function createCompilerRepo(t, compiler) {
  const root = createThemeRepo({
    paths: ["bin", "src", ".mise.toml"],
    linkDependencies: false,
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "themes/src"), { recursive: true });
  fs.writeFileSync(path.join(root, "themes/src/test.css"), "/* @theme test */");
  if (compiler) {
    fs.mkdirSync(path.join(root, "node_modules/.bin"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "node_modules/.bin/tailwindcss"),
      `#!${process.execPath}\n${compiler}`,
      { mode: 0o755 },
    );
  }
  return root;
}

for (const watch of [false, true]) {
  const label = watch ? "watch" : "build";
  test(`theme ${label} reports a missing compiler without an unhandled error`, async (t) => {
    const root = createCompilerRepo(t);
    const result = await runProcess(
      process.execPath,
      [
        path.join(root, "bin/marpx.js"),
        "--theme",
        "test",
        ...(watch ? ["--watch"] : []),
      ],
      { cwd: root, timeoutMs: 2000 },
    );
    assert.equal(result.status, 1, result.stderr);
    assert.match(
      result.stderr,
      /Error: failed to start theme compiler.*ENOENT/,
    );
    assert.doesNotMatch(result.stderr, /Unhandled 'error' event|node:events/);
  });
  test(`theme ${label} preserves a compiler signal as failure`, async (t) => {
    const root = createCompilerRepo(t, "process.kill(process.pid, 'SIGTERM');");
    const result = await runProcess(
      process.execPath,
      [
        path.join(root, "bin/marpx.js"),
        "--theme",
        "test",
        ...(watch ? ["--watch"] : []),
      ],
      { cwd: root, timeoutMs: 2000 },
    );
    assert.equal(result.status, 143, result.stderr);
  });
  test(`theme ${label} forwards a parent SIGTERM to its compiler`, async (t) => {
    const root = createCompilerRepo(
      t,
      [
        "process.on('SIGTERM', () => { console.log('compiler received SIGTERM'); process.exit(0); });",
        "setInterval(() => {}, 1000);",
        "process.kill(process.ppid, 'SIGTERM');",
      ].join("\n"),
    );
    const result = await runProcess(
      process.execPath,
      [
        path.join(root, "bin/marpx.js"),
        "--theme",
        "test",
        ...(watch ? ["--watch"] : []),
      ],
      { cwd: root, timeoutMs: 2000 },
    );
    assert.equal(result.status, 143, result.stderr);
    assert.equal(result.error, undefined);
    assert.match(result.stdout, /compiler received SIGTERM/);
  });
}
