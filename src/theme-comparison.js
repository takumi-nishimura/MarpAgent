const fs = require("node:fs");
const path = require("node:path");
const { findCustomPixelSizes, injectCustomSizeMetadata } = require("./canvas-size");
const { validateDeckWithVisualCheck } = require("./deck-validator");
const { buildSlideMap, renderedSlides, findSlideByDisplayedPage } = require("./slide-map");
const { measureThemeInPage } = require("./theme-metrics");
const { measureRenderedSlides } = require("./visual-overflow");

const THEME_DIRECTORY = path.join(__dirname, "..", "themes");

function resolveThemes(list) {
  const available = fs.readdirSync(THEME_DIRECTORY, { withFileTypes: true })
    .filter((file) => file.isFile() && /^[a-z][a-z0-9-]*\.css$/.test(file.name))
    .map((file) => file.name.slice(0, -4))
    .sort();
  const names = list === "all"
    ? [...available.filter((name) => name === "lab"), ...available.filter((name) => name !== "lab")]
    : list.split(",").map((name) => name.trim());
  for (const name of names) {
    if (!available.includes(name)) {
      throw new Error(`Unknown theme "${name}". Compiled themes: ${available.join(", ")}.`);
    }
  }
  if (names.length < 2 || new Set(names).size !== names.length) {
    throw new Error("--compare-themes requires at least two distinct theme names, without duplicates.");
  }
  return names;
}

function selectSlides(map, selector) {
  const slides = renderedSlides(map);
  if (!slides.length) throw new Error("There are no visible slides to compare.");
  if (selector === undefined) return slides;
  const match = /^(rendered:)?(\d+)$/.exec(selector);
  const number = Number(match?.[2]);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error("Choose a positive displayed page number or rendered:N.");
  }
  const entry = match[1] ? slides[number - 1] : findSlideByDisplayedPage(map, number);
  if (!entry) {
    throw new Error(`${match[1] ? "rendered position" : "displayed page"} ${number} was not found.`);
  }
  return [entry];
}

function summarize(theme, variants) {
  const findings = variants.flatMap((variant) => variant.findings);
  return {
    theme,
    wrappedHeadings: variants.filter((variant) => variant.headingLines > 1).length,
    clippedCodeBlocks: variants.reduce((sum, variant) => sum + variant.codeOverflow.length, 0),
    errors: findings.filter((finding) => finding.severity === "error").length,
    warnings: findings.filter((finding) => finding.severity === "warning").length,
  };
}

// Compare rounded geometry in document order. An unchanged largest figure
// can hide a smaller figure shrinking in a different column.
function metricDifferences(variants) {
  return ["headingLines", "figures", "codeOverflow", "findings"].filter((key) => {
    const first = JSON.stringify(variants[0][key]);
    return variants.some((variant) => JSON.stringify(variant[key]) !== first);
  });
}

// The browser audit and the gallery use one render per theme. A failed
// render or mismatched slide must never produce a partial comparison.
async function compareThemes(deckPath, { themes, selector, output, vaultRoot }) {
  const names = resolveThemes(themes);
  if (output) {
    const source = fs.statSync(deckPath);
    const target = fs.statSync(output, { throwIfNoEntry: false });
    if (target && target.dev === source.dev && target.ino === source.ino) {
      throw new Error("The comparison cannot replace its source.");
    }
  }
  const markdown = fs.readFileSync(deckPath, "utf8");
  const map = buildSlideMap(markdown);
  const visible = renderedSlides(map);
  const slides = selectSlides(map, selector).map(({ slide, renderedSlide, page, line, endLine }) =>
    ({ slide, renderedSlide, page, line, endLine, variants: [] }));
  const sizes = findCustomPixelSizes(markdown);
  const screenshots = new Map();
  const totals = [];

  for (const name of names) {
    const css = fs.readFileSync(path.join(THEME_DIRECTORY, name + ".css"), "utf8");
    const theme = { name, css: injectCustomSizeMetadata(css, sizes) };
    let metrics;
    let measurement;
    async function onReady(page) {
      const sections = page.locator("svg[data-marpit-svg] > foreignObject > section[id]");
      metrics = await sections.evaluateAll(measureThemeInPage);
      if (metrics.length !== visible.length || metrics.some((metric, i) =>
        metric.sectionId !== visible[i].sectionId || metric.theme !== name)) {
        throw new Error(`The rendered slides do not match the source map or requested theme "${name}".`);
      }
      if (output) {
        for (const slide of slides) {
          const image = await sections.nth(slide.renderedSlide - 1).screenshot({ animations: "disabled" });
          screenshots.set(`${name}:${slide.renderedSlide}`, image.toString("base64"));
        }
      }
    }
    const validation = await validateDeckWithVisualCheck(deckPath, {
      slideMap: map,
      strictVisual: true,
      async measureRenderedSlides(file, options) {
        measurement = await measureRenderedSlides(file, { ...options, theme, onReady });
        return measurement;
      },
    });
    if (fs.readFileSync(deckPath, "utf8") !== markdown) {
      throw new Error("The Markdown changed during comparison. Rerun on a stable source.");
    }
    const variants = slides.map((slide) => {
      const index = slide.renderedSlide - 1;
      const { theme, widthPx, heightPx, headingLines, figures, largestFigurePercent } = metrics[index];
      const reference = slide.variants[0];
      if (reference && (reference.widthPx !== widthPx || reference.heightPx !== heightPx)) {
        throw new Error(`Canvas size changed in theme "${name}" at rendered:${index + 1}.`);
      }
      // Source hints describe the same Markdown in every variant. Compare
      // only actionable findings, without private excerpts or paths.
      const findings = validation.findings
        .filter((f) => f.slide === slide.slide && ["error", "warning"].includes(f.severity))
        .map(({ ruleId, severity }) => ({ ruleId, severity }));
      const variant = {
        theme, widthPx, heightPx, headingLines, figures, largestFigurePercent,
        codeOverflow: measurement.slides[index].codeOverflow,
        findings,
      };
      slide.variants.push(variant);
      return variant;
    });
    totals.push(summarize(name, variants));
  }

  for (const slide of slides) slide.differences = metricDifferences(slide.variants);
  const result = { themes: names, totals, slides };
  if (output) {
    const { comparisonHtml } = require("./theme-comparison-html");
    const { publishFile, publishVaultFile } = require("./vault-output");
    const html = comparisonHtml(result, screenshots);
    if (vaultRoot) publishVaultFile(vaultRoot, undefined, output, html);
    else publishFile(undefined, output, html);
  }
  return result;
}

function formatComparison({ totals, slides }) {
  const lines = totals.map(({ theme, wrappedHeadings, clippedCodeBlocks, errors, warnings }) =>
    `${theme}   wrapped headings: ${wrappedHeadings}   clipped code blocks: ${clippedCodeBlocks}   errors: ${errors}   warnings: ${warnings}`);
  const changed = slides.filter((slide) => slide.differences.length);
  lines.push(`Metric differences: ${changed.length}/${slides.length} slides`,
    "", "Page\tRendered\tSource\tTheme\tHeading lines\tLargest figure\tClipped code (x/y)\tFindings");
  for (const slide of slides) {
    for (const variant of slide.variants) {
      const code = variant.codeOverflow.map(({ block, horizontalPx, verticalPx }) =>
        `#${block} ${horizontalPx}/${verticalPx}px`).join(", ");
      const findings = variant.findings.map((f) => `${f.severity}:${f.ruleId}`).join(", ");
      lines.push([
        slide.page ?? "-", slide.renderedSlide, slide.slide, variant.theme,
        variant.headingLines || "-", variant.largestFigurePercent === null ? "-" : variant.largestFigurePercent + "%",
        code || "-", findings || "-",
      ].join("\t"));
    }
  }
  return lines.join("\n");
}

module.exports = { compareThemes, formatComparison, metricDifferences, resolveThemes, selectSlides };
