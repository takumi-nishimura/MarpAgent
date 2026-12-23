#!/usr/bin/env node
const { parseArgs } = require("node:util");
const { extractVaultFile } = require("../src/vault-extract");

const usage = "Usage: node bin/marpx-extract.js --vault <root> <source.md>";

function main() {
  const { values, positionals } = parseArgs({
    options: {
      vault: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: true,
  });
  if (values.help) {
    process.stdout.write(usage + "\n");
    return;
  }
  if (!values.vault || positionals.length !== 1) throw new Error(usage);

  const result = extractVaultFile({
    root: values.vault,
    source: positionals[0],
  });
  process.stdout.write(JSON.stringify(result) + "\n");
}

try {
  main();
} catch (error) {
  process.stderr.write(`marpx-extract: ${error.message}\n`);
  process.exitCode = 1;
}
