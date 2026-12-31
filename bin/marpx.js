#!/usr/bin/env node
const { parseArgs } = require("node:util");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync, spawn } = require("node:child_process");
const { enforceSupportedNodeRuntime } = require("../src/runtime-version");
const { marpBrowserArgs } = require("../src/marp-browser");
const { conversionTimeout, runConversion } = require("../src/conversion-runtime");

enforceSupportedNodeRuntime();

if (process.argv[2] === "theme") {
  try { require("../src/theme-cli").run(process.argv.slice(3)); }
  catch (error) { console.error("Error: " + error.message); process.exitCode = 1; }
  return;
}

// Asset subcommands have their own options and do not start a render process.
if (process.argv[2] === "assets") {
  require("../src/assets-cli").runAssetsCli(process.argv.slice(3));
  return;
}

const repoRoot = path.resolve(__dirname, "..");
const scriptsDir = path.join(repoRoot, "scripts");
const configPath = path.join(repoRoot, "marp.config.js");

function printUsage() {
  console.log(`Usage: marpx [options] <file> [page]
       marpx theme list | theme <new|validate|preview> <name>
       marpx assets <list|search|doctor|reuse> [options]

Options:
  -p, --preview            Single-shot preview (like marp --preview)
  --vault <root>           Render one Markdown file from an Obsidian Vault
  --slide-map              List source lines, rendered positions, and displayed pages
  --reading-map            List visible slide headings, image descriptions, and captions
  --overview               Open in overview mode
  --pdf                    Export to PDF
  --pptx                   Export to PPTX
  --html                   Export to standalone HTML
  --zip                    Export a portable HTML resource bundle
  --strict-offline          Reject remote/unsupported dependencies (for --zip)
  --bundle-root <dir>       Allowed resource root (default: this repository)
  --max-bundle-files <n>    Resource limit (default: 10000; for --zip)
  --max-bundle-bytes <n>    Resource byte limit (default: 268435456; for --zip)
  --images [png|jpeg]      Export each slide as an image (default: png)
  --lint                   Deprecated alias of -v
  --autofix                Apply safe autofixes (for -v, --lint)
  --dry-run                Show an --autofix diff or --zip manifest without writing
  --doctor                 Run environment diagnostics
  --strict                 Require the rendered check (fail if it cannot run)
  --hints                  List source-heuristic hints (for -v, --lint)
  --lint-source            Check Markdown authoring without rendering
  --screenshot <selector>  Screenshot a displayed page or a rendered:N position
  --compare-themes [list]  Compare compiled themes (comma-separated names or all)
  -v, --validate           Validate deck
  -n, --new                Create new deck
  --paper                  Scaffold an A-series paper deck (with --new)
  --outline                Deprecated: generate outline from a legacy brief
  --no-strict-brief        Allow incomplete legacy brief schema for --outline
  --format <fmt>           Output format: text, json, sarif
  --theme [name]           Build theme(s) (all if name omitted)
  --theme-new              Scaffold a new theme
  --source-url <url>       Source URL note for --theme-new
  --force                  Overwrite existing files (for --new, --theme-new, --outline, --zip)
  --no-build               Scaffold only; skip token/theme build for --theme-new
  -w, --watch              Watch mode (for --theme)
  -o, --output <path>      Path for exports, screenshots, outlines or comparison HTML
  --report-dir <dir>       Report directory (for -v, --lint)
  -h, --help               Show this help

Without options, starts a live-reload server (serve + watch).

Page arguments (serve [page], --overview [page], --screenshot <page>) take the
page number shown on the slide. Decks that show no page numbers take the
position among rendered slides instead. Hidden slides cannot be addressed.
For --screenshot and --compare-themes, rendered:N selects the Nth visible slide.
Comparisons require rendering. Add --strict to exit nonzero on validation errors.

Examples:
  marpx assets list --repo . --format json  List repository media
  marpx assets search "figure" --preview    Search and write a local preview
  marpx assets --help                     Asset reuse and diagnostic options
  marpx decks/2025/talk/slide.md            Serve with live reload (default)
  marpx decks/2025/talk/slide.md 5          Serve, open at displayed page 5
  marpx decks/2025/talk/slide.md -p         Single-shot preview
  marpx decks/2025/talk/slide.md --overview Overview mode
  marpx decks/2025/talk/slide.md --pdf      Export PDF
  marpx decks/2025/talk/slide.md --pptx     Export PPTX
  marpx decks/2025/talk/slide.md --html     Export standalone HTML
  marpx decks/2025/talk/slide.md --zip --output out/talk.zip  Export a portable bundle
  marpx decks/2025/talk/slide.md --zip --dry-run  Inspect the collection manifest
  marpx decks/2025/talk/slide.md --zip --strict-offline  Require local dependencies
  marpx decks/2025/talk/slide.md --images jpeg --output out/slide.jpg  Export slide images
  marpx decks/2025/talk/slide.md --pdf --output out/talk.pdf  Export PDF to a chosen path
  marpx decks/2025/talk/slide.md --screenshot 5  Screenshot the slide showing page 5
  marpx decks/2025/talk/slide.md --compare-themes all --format json
  marpx decks/2025/talk/slide.md 5 --compare-themes lab,folio -o compare.html
  marpx decks/2025/talk/slide.md --screenshot 5 --output out/slide5.png  Screenshot to a chosen path
  marpx decks/2025/talk/slide.md -v         Validate
  marpx decks/2025/talk/slide.md -v --autofix  Validate with safe autofix
  marpx decks/2025/talk/slide.md -v --autofix --dry-run  Preview autofix changes as a diff
  marpx -n decks/2025/talk                  New deck
  marpx -n decks/2025/paper --paper         New A-series paper deck
  marpx --doctor                             Environment diagnostics
  marpx --theme                             Build all themes
  marpx --theme lab                         Build lab theme only
  marpx --theme-new my-theme --source-url https://example.com/design  New theme scaffold
  marpx --theme -w                          Watch all themes`);
}

// parseArgs string options require a value. Expand bare flags only when
// there is no following non-flag token.
const cliArgs = process.argv
  .slice(2)
  .map((arg, index, all) => {
    if (all[index + 1] !== undefined && !all[index + 1].startsWith("-")) return arg;
    if (arg === "--images") return "--images=png";
    if (arg === "--compare-themes") return "--compare-themes=all";
    return arg;
  });

let parsed;

try {
  parsed = parseArgs({
    args: cliArgs,
    options: {
      preview: { type: "boolean", short: "p", default: false },
      vault: { type: "string" },
      "slide-map": { type: "boolean" },
      "reading-map": { type: "boolean" },
      overview: { type: "boolean", default: false },
      pdf: { type: "boolean", default: false },
      pptx: { type: "boolean", default: false },
      html: { type: "boolean", default: false },
      zip: { type: "boolean", default: false },
      "strict-offline": { type: "boolean", default: false },
      "bundle-root": { type: "string" },
      "max-bundle-files": { type: "string" },
      "max-bundle-bytes": { type: "string" },
      images: { type: "string" },
      screenshot: { type: "string" },
      "compare-themes": { type: "string" },
      lint: { type: "boolean", default: false },
      autofix: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      doctor: { type: "boolean", default: false },
      strict: { type: "boolean", default: false },
      hints: { type: "boolean", default: false },
      "lint-source": { type: "boolean" },
      validate: { type: "boolean", short: "v", default: false },
      new: { type: "boolean", short: "n", default: false },
      paper: { type: "boolean", default: false },
      poster: { type: "boolean", default: false },
      outline: { type: "boolean", default: false },
      "no-strict-brief": { type: "boolean", default: false },
      format: { type: "string" },
      theme: { type: "boolean", default: false },
      "theme-new": { type: "boolean", default: false },
      "source-url": { type: "string" },
      force: { type: "boolean", default: false },
      "no-build": { type: "boolean", default: false },
      watch: { type: "boolean", short: "w", default: false },
      output: { type: "string", short: "o" },
      "report-dir": { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
    strict: true,
  });
} catch (error) {
  console.error(error.message);
  printUsage();
  process.exit(1);
}

const { values, positionals } = parsed;

if (values.help) {
  printUsage();
  process.exit(0);
}

// Determine mode from flags (default: serve)
const modes = [
  "preview",
  "overview",
  "slide-map",
  "reading-map",
  "pdf",
  "pptx",
  "html",
  "zip",
  "images",
  "screenshot",
  "compare-themes",
  "lint",
  "doctor",
  "lint-source",
  "validate",
  "new",
  "outline",
  "theme",
  "theme-new",
].filter(
  (m) => ["screenshot", "compare-themes"].includes(m) ? values[m] !== undefined : values[m],
);

if (modes.length > 1) {
  console.error(`Error: conflicting options: ${modes.map((m) => `--${m}`).join(", ")}`);
  process.exit(1);
}

const mode = modes[0] || "serve";

const exportModes = new Set(["pdf", "pptx", "html", "images", "zip"]);
const outputModes = new Set([...exportModes, "screenshot", "outline", "compare-themes"]);

if (values.images !== undefined && !["png", "jpeg"].includes(values.images)) {
  console.error(`Error: --images must be "png" or "jpeg"`);
  process.exit(1);
}

if (values.output && !outputModes.has(mode)) {
  console.error(
    "Error: --output can only be used with --outline, --screenshot, --pdf, --pptx, --html, --images, --zip, or --compare-themes",
  );
  process.exit(1);
}

if (values.autofix && mode !== "validate" && mode !== "lint") {
  console.error("Error: --autofix can only be used with --validate or --lint");
  process.exit(1);
}

if (values["dry-run"] && !values.autofix && mode !== "zip") {
  console.error("Error: --dry-run requires --autofix or --zip");
  process.exit(1);
}

for (const option of [
  "strict-offline",
  "bundle-root",
  "max-bundle-files",
  "max-bundle-bytes",
]) {
  if (
    (values[option] === true || typeof values[option] === "string") &&
    mode !== "zip"
  ) {
    console.error(`Error: --${option} can only be used with --zip`);
    process.exit(1);
  }
}
if (values["bundle-root"] !== undefined && values["bundle-root"].trim() === "") {
  console.error("Error: --bundle-root requires a directory path");
  process.exit(1);
}
for (const option of ["max-bundle-files", "max-bundle-bytes"]) {
  if (
    values[option] !== undefined &&
    (!/^[1-9]\d*$/.test(values[option]) ||
      !Number.isSafeInteger(Number(values[option])))
  ) {
    console.error(`Error: --${option} must be a positive safe integer`);
    process.exit(1);
  }
}

if (values.hints && mode !== "validate" && mode !== "lint") {
  console.error("Error: --hints can only be used with --validate or --lint");
  process.exit(1);
}

if (values.strict && !["validate", "lint", "compare-themes"].includes(mode)) {
  console.error("Error: --strict can only be used with --validate, --lint, or --compare-themes");
  process.exit(1);
}

if (values.format && !["validate", "lint", "doctor", "slide-map", "reading-map", "compare-themes"].includes(mode)) {
  console.error(
    "Error: --format can only be used with --validate, --lint, --doctor, --slide-map, --reading-map, or --compare-themes",
  );
  process.exit(1);
}

if (values["no-strict-brief"] && mode !== "outline") {
  console.error("Error: --no-strict-brief can only be used with --outline");
  process.exit(1);
}

if (values.poster) {
  console.error("Error: --poster has been replaced by --paper.");
  process.exit(1);
}

if (values.paper && mode !== "new") {
  console.error("Error: --paper can only be used with --new");
  process.exit(1);
}

if (values.watch && mode !== "theme") {
  console.error("Error: --watch can only be used with --theme");
  process.exit(1);
}

if (values["source-url"] && mode !== "theme-new") {
  console.error("Error: --source-url can only be used with --theme-new");
  process.exit(1);
}

if (
  values.force &&
  mode !== "theme-new" &&
  mode !== "new" &&
  mode !== "outline" &&
  mode !== "zip"
) {
  console.error(
    "Error: --force can only be used with --new, --theme-new, --outline, or --zip",
  );
  process.exit(1);
}

if (values["no-build"] && mode !== "theme-new") {
  console.error("Error: --no-build can only be used with --theme-new");
  process.exit(1);
}

if (values.format && !["text", "json", "sarif"].includes(values.format)) {
  console.error(`Error: unsupported --format value "${values.format}"`);
  process.exit(1);
}

if (mode === "lint-source") {
  try {
    if (positionals.length !== 1) throw new Error("--lint-source requires one Markdown file.");
    const input = values.vault === undefined
      ? { source: path.resolve(positionals[0]) }
      : require("../src/vault-stage").openVault(values.vault, positionals[0]);
    const findings = require("../src/authoring-diagnostics").lintSource({
      root: input.root, source: input.input ?? input.source,
    });
    for (const message of findings) console.error(message);
    console.log(`Source findings: ${findings.length}`);
    if (findings.length) process.exitCode = 1;
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  }
  return;
}

if (mode === "compare-themes") {
  if (positionals.length < 1 || positionals.length > 2 || !["text", "json"].includes(values.format ?? "text")) {
    console.error("Usage: marpx <deck.md> [page|rendered:N] --compare-themes [list] [--format text|json] [-o compare.html]");
    process.exit(1);
  }
  if (values.output !== undefined && path.extname(values.output).toLowerCase() !== ".html") {
    console.error("Error: --compare-themes requires an .html output path");
    process.exit(1);
  }
}

let vault;
let vaultStage;
let vaultOutput;
const screenshotTempDir = os.tmpdir();
if (values.vault !== undefined) {
  try {
    const interactive = ["serve", "preview", "overview"].includes(mode);
    if (![...exportModes, "serve", "preview", "overview", "slide-map", "reading-map", "screenshot", "compare-themes", "validate", "lint"].includes(mode))
      throw new Error(`--vault cannot be used with --${mode}.`);
    if (positionals.length < 1 || positionals.length > (interactive || mode === "compare-themes" ? 2 : 1))
      throw new Error("--vault requires a single Markdown file.");
    if (values.autofix)
      throw new Error("--autofix is unavailable in Vault mode because validation uses transformed Markdown.");
    if (values["bundle-root"] !== undefined)
      throw new Error("--bundle-root cannot be combined with --vault.");

    const { assertOutsideVault, openVault, prepareVaultStage } = require("../src/vault-stage");
    vault = openVault(values.vault, positionals[0]);
    process.env.MARP_AGENT_D2_CWD ||= repoRoot;
    if (interactive) {
      require("../src/vault-preview").runVaultPreview({
        vault, positionals, mode, repoRoot, configPath,
      }).catch((error) => {
        console.error(`Error: ${error.message}`);
        process.exitCode = 1;
      });
      return;
    }
    const stem = path.basename(vault.source, path.extname(vault.source));
    if (exportModes.has(mode)) {
      const extension = mode === "images" ? (values.images === "jpeg" ? "jpg" : "png") : mode;
      vaultOutput = path.resolve(values.output ?? `${stem}.${extension}`);
      if (!values["dry-run"]) assertOutsideVault(vault.root, vaultOutput);
    }
    if (mode === "screenshot") assertOutsideVault(vault.root, values.output ? path.resolve(values.output) : screenshotTempDir);
    if (mode === "compare-themes" && values.output) assertOutsideVault(vault.root, path.resolve(values.output));
    if (values["report-dir"]) {
      require("../src/vault-output").assertSafeReport(vault.root, path.resolve(values["report-dir"]));
    }
    vaultStage = prepareVaultStage({
      ...vault, distribution: true,
      staticMedia: ["pdf", "pptx", "screenshot", "images", "compare-themes"].includes(mode),
    });
    process.once("exit", vaultStage.dispose);
    require("../src/vault-render").inspectVaultAssets(vaultStage, false);
    delete process.env.MARP_AGENT_SHARED_DECK_DIR;
    process.env.MARP_AGENT_VAULT_RENDER = "distribution";
    // Marp/Chromium create their own temporary inputs and profiles.
    for (const key of ["TMPDIR", "TEMP", "TMP"])
      process.env[key] = vaultStage.runtimeDirectory;
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}
const deckPath = vaultStage?.deckPath ?? positionals[0];

// Forward termination signals so killing marpx also stops the mode script it
// spawned (and that script's own children). marpx stays alive until the child
// exits, then reports the child's status via the exit handler.
function forwardChildSignals(child) {
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      if (!child.killed) child.kill(signal);
    });
  }
}

// Keep D2/mise and relative explicit fonts in the original project even when
// a mode script renders from this checkout or a temporary copied deck.
process.env.MARP_AGENT_D2_CWD ||= positionals[0]
  ? path.dirname(path.resolve(positionals[0]))
  : process.cwd();

// Dispatch to existing scripts
function runScript(scriptName, args) {
  const scriptPath = path.join(scriptsDir, scriptName);
  const child = spawn(process.execPath, [scriptPath, ...args], {
    cwd: repoRoot,
    stdio: "inherit",
  });

  forwardChildSignals(child);

  child.once("error", (error) => {
    console.error(`Error: failed to start ${scriptPath}: ${error.message}`);
    process.exit(1);
  });

  child.on("exit", (code, signal) => {
    if (signal) {
      process.exit(signal === "SIGINT" ? 130 : 143);
    }
    process.exit(code ?? 1);
  });
}

function getMarpCommand(args) {
  // Theme commands do not require Marp or its rendering dependencies.
  return require("../src/preview-runtime").getMarpCommand(repoRoot, args);
}

function discoverThemes() {
  const srcDir = path.join(repoRoot, "themes", "src");
  return fs
    .readdirSync(srcDir)
    .filter((f) => f.endsWith(".css") && !f.startsWith("_"))
    .map((f) => f.replace(/\.css$/, ""));
}

function getTailwindBin() {
  return path.join(repoRoot, "node_modules", ".bin", "tailwindcss");
}

function designExists(name) {
  return fs.existsSync(path.join(repoRoot, "designs", name, "DESIGN.md"));
}

function generateDesignTokens(name) {
  if (!designExists(name)) return;
  execFileSync(
    process.execPath,
    [path.join(scriptsDir, "generate-design-tokens.js"), "--design", name],
    { cwd: repoRoot, stdio: "inherit" },
  );
}

function watchDesignTokens(names) {
  const timers = new Map();
  const watchers = [];

  for (const name of names) {
    if (!designExists(name)) continue;
    const designPath = path.join(repoRoot, "designs", name, "DESIGN.md");
    // Editors commonly replace DESIGN.md with a new inode on save. Watch
    // its parent so subsequent saves keep reaching the same watcher.
    const watcher = fs.watch(path.dirname(designPath), (_event, fileName) => {
      if (fileName && fileName.toString() !== path.basename(designPath)) return;
      const currentTimer = timers.get(name);
      if (currentTimer) clearTimeout(currentTimer);
      timers.set(
        name,
        setTimeout(() => {
          timers.delete(name);
          try {
            generateDesignTokens(name);
          } catch (error) {
            console.error(
              `Error: failed to regenerate ${name} design tokens: ${error.message}`,
            );
          }
        }, 100),
      );
    });
    watchers.push(watcher);
    console.log(`[theme:${name}] Watching designs/${name}/DESIGN.md`);
  }
  return () => {
    for (const timer of timers.values()) clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
  };
}

// Upper bound for one-shot conversions so a stalled browser fails with a
// clear error instead of hanging (ISS-0029). The interactive --preview is not
// bounded. Override with MARP_AGENT_CONVERT_TIMEOUT_MS.
let CONVERT_TIMEOUT_MS;
if ([...exportModes, "screenshot", "compare-themes", "validate", "lint"].includes(mode)) {
  try {
    CONVERT_TIMEOUT_MS = conversionTimeout();
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}

function runMarp(extraArgs, { timeoutMs = null, onSuccess } = {}) {
  let marpCommand;
  let browserArgs;
  try {
    marpCommand = getMarpCommand([]);
    if (!fs.existsSync(marpCommand.file)) {
      throw new Error(`Marp CLI binary not found: ${marpCommand.file}`);
    }
    browserArgs = mode === "html" ? [] : marpBrowserArgs({ repoRoot });
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }

  runConversion(
    marpCommand.file,
    [...marpCommand.args, ...browserArgs, "--config", configPath, ...extraArgs],
    {
      cwd: repoRoot,
      timeoutMs,
      env: {
        ...process.env,
        MARP_AGENT_SHARED_DECK_DIR: path.dirname(path.resolve(deckPath)),
        MARP_AGENT_D2_CWD: process.env.MARP_AGENT_D2_CWD || process.cwd(),
        ...(exportModes.has(mode) ? { MARP_AGENT_D2_STRICT: "1" } : {}),
      },
    },
  )
    .then((code) => {
      if (code === 0) onSuccess?.();
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(`Error: ${error.message}`);
      process.exitCode = 1;
    });
}

switch (mode) {
  case "compare-themes": {
    const { compareThemes, formatComparison } = require("../src/theme-comparison");
    compareThemes(deckPath, {
      themes: values["compare-themes"],
      selector: positionals[1],
      output: values.output && path.resolve(values.output),
      vaultRoot: vault?.root,
    }).then((result) => {
      console.log(values.format === "json" ? JSON.stringify(result, null, 2) : formatComparison(result));
      if (values.strict && result.totals.some(({ errors }) => errors)) process.exitCode = 1;
    }).catch((error) => {
      console.error(`Error: ${error.message}`);
      process.exitCode = 1;
    });
    break;
  }
  case "reading-map":
  case "slide-map": {
    if (positionals.length !== 1 || !["text", "json"].includes(values.format ?? "text")) {
      console.error(`Usage: marpx <deck.md> --${mode} [--format text|json]`);
      process.exitCode = 1;
      break;
    }
    try {
      if (mode === "reading-map") {
        const { buildReadingMap, formatReadingMap } = require("../src/reading-map");
        const rows = buildReadingMap(fs.readFileSync(deckPath, "utf8"));
        console.log(values.format === "json" ? JSON.stringify(rows, null, 2) : formatReadingMap(rows));
        break;
      }
      const { buildSlideMapForFile } = require("../src/slide-map");
      const rows = buildSlideMapForFile(deckPath).map(({ raw, ...identity }) => identity);
      if (values.format === "json") {
        console.log(JSON.stringify(rows, null, 2));
      } else {
        console.log("Source slide\tRendered\tPage\tSource lines");
        for (const { slide, renderedSlide, page, line, endLine } of rows) {
          console.log([slide, renderedSlide ?? "hidden", page ?? "-", `${line}-${endLine}`].join("\t"));
        }
      }
    } catch (error) {
      console.error(`Error: ${error.message}`);
      process.exitCode = 1;
    }
    break;
  }

  case "zip": {
    if (positionals.length !== 1) {
      console.error("Error: exactly one file path required for --zip");
      process.exitCode = 1;
      break;
    }
    try {
      const { exportPortableBundle } = require("../src/portable-export");
      const result = exportPortableBundle({
        deckPath,
        repoRoot: vaultStage?.directory ??
          (values["bundle-root"] ? path.resolve(values["bundle-root"]) : repoRoot),
        outputPath: vaultOutput ?? values.output,
        beforeWrite: vault
          ? () => require("../src/vault-stage").assertOutsideVault(vault.root, vaultOutput)
          : undefined,
        vaultResources: Boolean(vaultStage),
        dryRun: values["dry-run"],
        force: values.force,
        strictOffline: values["strict-offline"],
        maxFiles: values["max-bundle-files"] === undefined
          ? undefined
          : Number(values["max-bundle-files"]),
        maxBytes: values["max-bundle-bytes"] === undefined
          ? undefined
          : Number(values["max-bundle-bytes"]),
      });
      if (values["dry-run"]) console.log(JSON.stringify(result.manifest, null, 2));
      else if (result.errors.length)
        console.error(JSON.stringify(result.errors, null, 2));
      else console.log(`Portable HTML bundle: ${result.outputPath}`);
      if (result.errors.length) process.exitCode = 1;
    } catch (error) {
      console.error(`Error: ${error.message}`);
      if (error.code) console.error(error.code);
      process.exitCode = 1;
    }
    break;
  }

  case "serve":
    runScript("marp-serve.js", positionals);
    break;

  case "preview": {
    if (positionals.length === 0) {
      console.error("Error: file path required for --preview");
      process.exit(1);
    }
    runMarp(["--preview", ...positionals]);
    break;
  }

  case "overview":
    runScript("preview-overview.js", positionals);
    break;

  case "screenshot": {
    if (positionals.length === 0) {
      console.error("Error: file path required for --screenshot");
      process.exit(1);
    }

    const ssDeckPath = path.resolve(deckPath);
    const { resolveScreenshotTarget } = require("../src/marp-pagination");
    const { renderToHtml, screenshotSlide } = require("../src/visual-overflow");
    let target;
    try {
      target = resolveScreenshotTarget(ssDeckPath, configPath, values.screenshot);
    } catch (error) {
      console.error(`Error: ${error.message}`);
      process.exit(1);
    }

    let htmlPath;
    let tempRoot;
    const screenshotStarted = Date.now();

    Promise.resolve()
      .then(() => {
        ({ htmlPath, tempRoot } = renderToHtml(ssDeckPath));
        require("../src/d2-diagnostics").assertD2RenderSucceeded(
          fs.readFileSync(htmlPath, "utf8"),
        );
        return screenshotSlide(htmlPath, target.slideId, {
          timeoutMs: Math.max(1, CONVERT_TIMEOUT_MS - (Date.now() - screenshotStarted)),
        });
      })
      .then((buffer) => {
        const screenshotPath = (values.output
          ? path.resolve(values.output)
          : path.join(
              screenshotTempDir,
              `marpx-screenshot-${path.parse(vault?.source ?? ssDeckPath).name}-${target.suffix}.png`,
            ));
        if (vault) {
          require("../src/vault-output").publishVaultFile(vault.root, undefined, screenshotPath, buffer);
        } else {
          fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
          fs.writeFileSync(screenshotPath, buffer);
        }
        process.stdout.write(screenshotPath + "\n");
      })
      .catch((err) => {
        console.error(`Error: ${err.message}`);
        process.exitCode = 1;
      })
      .finally(() => {
        if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
      });
    break;
  }

  // HTML is Marp's default conversion: no format flag, directed by -o.
  case "pdf":
  case "pptx":
  case "html":
  case "images": {
    if (positionals.length === 0) {
      console.error(`Error: file path required for --${mode}`);
      process.exit(1);
    }

    const args = [];
    if (mode === "pdf") args.push("--pdf");
    if (mode === "pptx") args.push("--pptx");
    if (mode === "images") args.push("--images", values.images);
    args.push("--allow-local-files");
    if (vaultStage) {
      const { exportVaultFiles } = require("../src/vault-output");
      const extension = mode === "images" ? (values.images === "jpeg" ? "jpg" : "png") : mode;
      const { renderOutput, publish } = exportVaultFiles({
        stage: vaultStage, root: vault.root, output: vaultOutput, mode, extension,
      });
      args.push("-o", renderOutput, deckPath);
      runMarp(args, {
        timeoutMs: CONVERT_TIMEOUT_MS,
        onSuccess() {
          for (const file of publish()) console.log(file);
        },
      });
    } else {
      if (values.output) args.push("-o", path.resolve(values.output));
      args.push(...positionals);
      runMarp(args, { timeoutMs: CONVERT_TIMEOUT_MS });
    }
    break;
  }

  // --lint is a deprecated alias of -v; scripts/lint-deck.js prints the
  // deprecation notice so direct script use shows it too.
  case "validate":
  case "lint": {
    const args = vaultStage ? [deckPath] : [...positionals];
    if (values["report-dir"]) {
      args.push("--report-dir", vault ? path.resolve(values["report-dir"]) : values["report-dir"]);
    }
    if (values.autofix) {
      args.push("--autofix");
    }
    if (values["dry-run"]) {
      args.push("--dry-run");
    }
    if (values.strict) {
      args.push("--strict-visual");
    }
    if (values.hints) {
      args.push("--hints");
    }
    if (values.format) {
      args.push("--format", values.format);
    }
    if (vaultStage) {
      if (mode === "lint") console.error("Warning: --lint is deprecated. Use --validate or -v.");
      require("../src/validate-cli").runValidationCli(args, {
        sourcePath: vault.source,
        guardArtifactOutput: (reportDir) => require("../src/vault-output").assertSafeReport(vault.root, reportDir),
      });
    } else {
      runScript(mode === "lint" ? "lint-deck.js" : "validate-deck.js", args);
    }
    break;
  }

  case "new": {
    const args = [...positionals];
    if (values.paper) {
      args.push("--paper");
    }
    if (values.force) {
      args.push("--force");
    }
    runScript("new-deck.js", args);
    break;
  }

  case "outline": {
    const args = [...positionals];
    if (values.output) {
      args.push("--output", values.output);
    }
    if (values["no-strict-brief"]) {
      args.push("--no-strict-brief");
    }
    if (values.force) {
      args.push("--force");
    }
    runScript("generate-outline.js", args);
    break;
  }

  case "doctor": {
    const args = [];
    if (values.format && ["text", "json"].includes(values.format)) {
      args.push("--format", values.format);
    } else if (values.format && !["text", "json"].includes(values.format)) {
      console.error('Error: --doctor supports only --format "text" or "json"');
      process.exit(1);
    }
    runScript("doctor.js", args);
    break;
  }

  case "theme": {
    const allThemes = discoverThemes();

    if (allThemes.length === 0) {
      console.error("Error: no themes found in themes/src/");
      process.exit(1);
    }

    // If a positional is given, treat it as a theme name filter
    const requestedName = positionals[0];
    const themes = requestedName
      ? allThemes.filter((t) => t === requestedName)
      : allThemes;

    if (themes.length === 0) {
      console.error(
        `Error: theme "${requestedName}" not found. Available: ${allThemes.join(", ")}`,
      );
      process.exit(1);
    }

    const designs = [...new Set([...themes, "lab", "muji", "toshiba", "folio"])];
    try {
      for (const name of designs) generateDesignTokens(name);
    } catch (error) {
      console.error(`Error: failed to generate design tokens: ${error.message}`);
      process.exit(1);
    }

    const tailwind = getTailwindBin();
    const watchFlag = values.watch;
    const children = [];

    const stopWatching = watchFlag ? watchDesignTokens(designs) : () => {};
    let exitCode = 0;
    let exited = 0;
    let shutdownTimer;
    const stopChildren = (signal) => {
      stopWatching();
      for (const child of children) child.kill(signal);
      if (!shutdownTimer) {
        shutdownTimer = setTimeout(() => {
          for (const child of children) child.kill("SIGKILL");
        }, 1000);
      }
    };
    for (const signal of ["SIGINT", "SIGTERM"]) {
      process.once(signal, () => {
        exitCode ||= 128 + os.constants.signals[signal];
        stopChildren(signal);
      });
    }

    for (const name of themes) {
      const input = path.join(repoRoot, "themes", "src", `${name}.css`);
      const output = path.join(repoRoot, "themes", `${name}.css`);
      const args = ["-i", input, "-o", output];
      if (watchFlag) args.push("--watch");

      const label = `[theme:${name}]`;
      console.log(`${label} ${input} -> ${output}${watchFlag ? " (watching)" : ""}`);

      const child = spawn(tailwind, args, {
        cwd: repoRoot,
        stdio: watchFlag ? "inherit" : ["inherit", "pipe", "pipe"],
      });

      if (!watchFlag) {
        child.stdout?.on("data", (d) => process.stdout.write(`${label} ${d}`));
        child.stderr?.on("data", (d) => process.stderr.write(`${label} ${d}`));
      }

      children.push(child);
      child.once("error", (error) => {
        console.error(`Error: failed to start theme compiler ${name}: ${error.message}`);
        exitCode ||= 1;
        stopChildren("SIGTERM");
      });
      // close also fires after spawn errors and after buffered diagnostics flush.
      child.once("close", (code, signal) => {
        exitCode ||= code ?? (signal ? 128 + os.constants.signals[signal] : 1);
        if (exitCode) stopChildren("SIGTERM");
        exited++;
        if (exited === children.length) {
          clearTimeout(shutdownTimer);
          stopWatching();
          process.exit(exitCode);
        }
      });
    }
    break;
  }

  case "theme-new": {
    const args = [...positionals];
    if (values["source-url"]) {
      args.push("--source-url", values["source-url"]);
    }
    if (values.force) {
      args.push("--force");
    }
    if (values["no-build"]) {
      args.push("--no-build");
    }
    runScript("new-theme.js", args);
    break;
  }
}
