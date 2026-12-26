const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { runConversionSync } = require("./conversion-runtime");
const { getMarpCommand } = require("./preview-runtime");
const { marpBrowserArgs } = require("./marp-browser");
const { isASeriesCanvas } = require("./canvas-size");
const { copyDeckForRender, findMissingAssets } = require("./media-assets");
const { splitFenceSegments } = require("./markdown-slides");
const { findClassFindings } = require("./class-diagnostics");
const {
  buildSlideMap,
  findSlide,
  formatSlideLabel,
} = require("./slide-map");

/**
 * Non-empty slides with their raw source, numbered by Markdown slide index.
 * Boundaries come from the configured Marp engine (src/slide-map.js); hidden
 * slides are included so their source is still checked.
 */
function splitSlides(markdown, options = {}) {
  const slideMap = options.slideMap || buildSlideMap(markdown);
  return slideMap
    .filter((entry) => entry.raw.trim() !== "")
    .map((entry) => ({ number: entry.slide, raw: entry.raw }));
}

/**
 * Add the slide identity fields to each finding: `renderedSlide` (1-based
 * rendered position, null when hidden), `sectionId`, `page` (displayed page
 * number, null when none is shown), and `line` (first source line of the
 * slide). `slide` stays the Markdown slide index.
 */
function attachSlideIdentity(findings, slideMap) {
  return findings.map((finding) => {
    const entry = findSlide(slideMap, finding.slide);
    const { slide, ...rest } = finding;
    return {
      slide,
      renderedSlide: entry ? entry.renderedSlide : null,
      sectionId: entry ? entry.sectionId : null,
      page: entry ? entry.page : null,
      line: entry ? entry.line : 1,
      ...rest,
    };
  });
}

/**
 * A-series paper decks are single dense canvases, not slide sequences, so the
 * per-slide density heuristics do not apply. Detect them from front matter
 * size directives such as `a4-portrait` or `a4-landscape`.
 */
function isPaperDeck(markdown) {
  return isASeriesCanvas(markdown);
}

function stripNonContent(raw) {
  return raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(
      /<div\s+class="footnote[^"]*"[\s\S]*?<\/div>\s*(?=<\/div>|$)/gi,
      "",
    );
}

function isHtmlOnlyLine(line) {
  return /^<\/?[a-z][^>]*>$/i.test(line);
}

function getVisibleLines(raw) {
  const lines = [];
  let inCodeFence = false;

  for (const originalLine of stripNonContent(raw).split(/\r?\n/)) {
    const line = originalLine.trim();
    if (line.startsWith("```")) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;
    if (!line) continue;
    if (isHtmlOnlyLine(line)) continue;
    lines.push(line);
  }

  return lines;
}

function getHeading(lines) {
  const heading = lines.find((line) => /^#{1,6}\s+/.test(line));
  return heading ? heading.replace(/^#{1,6}\s+/, "").trim() : null;
}

function countBullets(lines) {
  return lines.filter((line) => /^(?:[-*+]\s+|\d+\.\s+)/.test(line)).length;
}

function countTopLevelBullets(raw) {
  let count = 0;
  for (const segment of splitFenceSegments(stripNonContent(raw))) {
    if (segment.fenced) continue;
    for (const line of segment.text.split(/\r?\n/)) {
      if (/^(?:[-*+]\s+|\d+\.\s+)/.test(line)) count++;
    }
  }
  return count;
}

function detectTinyTypography(raw) {
  const classMatches = raw.match(/\btext-xs(?:2|3)\b/g) || [];
  const inlineMatches =
    raw.match(/font-size\s*:\s*(?:0\.[0-7]\d*|[1-9]\d?px)/gi) || [];
  const smallTags = raw.match(/<small>/g) || [];
  const triggers = [];
  for (const className of classMatches) triggers.push(`.${className}`);
  if (inlineMatches.length > 0) triggers.push("inline font-size");
  if (smallTags.length > 0) triggers.push("<small>");
  return {
    count: classMatches.length + inlineMatches.length + smallTags.length,
    triggers,
  };
}

/**
 * Walk a `<div class="col">` container and return the raw markup of each
 * immediate child column div, so each column's bullet budget can be reported
 * separately when `dense-bullets` fires across a multi-column layout.
 */
function findColumnContents(raw) {
  const colOpen = raw.match(/<div\s+class="col(?:\s[^"]*)?"[^>]*>/);
  if (!colOpen) return null;

  const tagRe = /<\/?div\b[^>]*>/g;
  tagRe.lastIndex = colOpen.index + colOpen[0].length;

  let depth = 1;
  let childStart = -1;
  const columns = [];

  let match;
  while ((match = tagRe.exec(raw)) !== null) {
    const isClose = match[0].startsWith("</");
    if (isClose) {
      depth -= 1;
      if (depth === 0) break;
      if (depth === 1 && childStart !== -1) {
        columns.push(raw.slice(childStart, match.index));
        childStart = -1;
      }
    } else {
      if (depth === 1 && childStart === -1) {
        childStart = tagRe.lastIndex;
      }
      depth += 1;
    }
  }

  return columns.length >= 2 ? columns : null;
}

/**
 * Check whether a body line that tripped the single-line cap came from a
 * callout block, so the message can name the source instead of leaving the
 * author to guess.
 */
function isLineFromCallout(line, raw) {
  const lines = raw.split(/\r?\n/);
  const target = line.trim();
  const idx = lines.findIndex((l) => {
    const stripped = l.replace(/^>\s*/, "").trim();
    return l.trim() === target || stripped === target;
  });
  if (idx === -1) return false;

  if (/^\s*>/.test(lines[idx])) return true;

  for (let i = idx - 1; i >= 0; i -= 1) {
    if (/<\/div>/i.test(lines[i])) return false;
    if (
      /<div\s+class="(?:note|tip|important|warning|caution)"/i.test(lines[i])
    ) {
      return true;
    }
  }
  return false;
}

function detectTableMetrics(lines) {
  const tableLines = lines.filter((line) => /^\|.*\|$/.test(line));
  if (tableLines.length < 2) {
    return { columns: 0, rows: 0 };
  }

  const columns = tableLines[0]
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean).length;
  const rows = Math.max(tableLines.length - 2, 0);
  return { columns, rows };
}

// Severity model (ADR-0001):
// - "error": a visible defect measured on the rendered slide, or a media file
//   the deck references that is definitely missing; fails the run.
// - "warning": a design risk measured on the render (edge crowding), or a
//   source heuristic reported while rendering was unavailable.
// - "info": source heuristics alongside a successful render, and class
//   availability advice in every mode; hidden from text output by default.
const HEURISTIC_SEVERITY = { fallback: "warning", measured: "info" };

function buildFinding(
  slide,
  ruleId,
  severity,
  title,
  suggestion,
  source = "heuristic",
) {
  return {
    slide: slide.number,
    ruleId,
    severity,
    source,
    title,
    suggestion,
  };
}

function countFindings(findings) {
  const counts = { errors: 0, warnings: 0, hints: 0 };
  for (const finding of findings) {
    if (finding.severity === "error") counts.errors += 1;
    else if (finding.severity === "warning") counts.warnings += 1;
    else counts.hints += 1;
  }
  return counts;
}

/**
 * Exit code for a validation result: 1 only when a visible defect was
 * measured, or 2 when requested artifacts could not be written. Heuristic
 * warnings and hints never fail the run on their own.
 */
function exitCodeFor(result) {
  if (result.artifacts?.errors?.length) return 2;
  return result.findings.some((finding) => finding.severity === "error")
    ? 1
    : 0;
}

function describeVisualCheck(visualCheck) {
  if (!visualCheck) return "not run";
  if (visualCheck.status === "measured") return "measured";
  return `skipped (${visualCheck.reason || "unknown reason"})`;
}

function lintSlide(slide, options = {}) {
  const severity = options.severity || HEURISTIC_SEVERITY.fallback;
  const lines = getVisibleLines(slide.raw);
  const heading = getHeading(lines);

  // A-series paper outputs are intentionally dense single-page canvases; the
  // slide-density heuristics below are meaningless for them. Visual overflow
  // is still measured separately in validateDeckWithVisualCheck.
  if (options.paper) {
    return { slide: slide.number, heading, findings: [] };
  }

  const findings = [];
  const bulletCount = countBullets(lines);
  const topLevelBulletCount = countTopLevelBullets(slide.raw);
  const textLines = lines.filter(
    (line) =>
      !/^(?:[-*+]\s+|\d+\.\s+|<[^>]+>|\|.*\|$)/.test(line) &&
      !/^#{1,6}\s+/.test(line),
  );
  const figureCount = (
    slide.raw.match(/!\[[^\]]*\]\([^)]+\)|<img\b|<figure\b|<video\b/gi) || []
  ).length;
  const tableMetrics = detectTableMetrics(lines);
  const strippedRaw = stripNonContent(slide.raw);
  const tinyTypography = detectTinyTypography(strippedRaw);
  const contentLines = lines.filter((line) => !/^\|.*\|$/.test(line));
  const totalChars = contentLines.join(" ").length;

  if (heading && heading.length > 48) {
    findings.push(
      buildFinding(
        slide,
        "long-heading",
        severity,
        `Heading is ${heading.length} characters long.`,
        "Shorten the slide title and move the detail into body content or a follow-up slide.",
      ),
    );
  }

  if (topLevelBulletCount >= 9) {
    const columnContents = findColumnContents(slide.raw);
    let denseBulletsTitle = `Slide contains ${topLevelBulletCount} top-level bullet items.`;
    if (columnContents) {
      const perColumn = columnContents.map((column) =>
        countTopLevelBullets(column),
      );
      const totalAcrossColumns = perColumn.reduce((sum, n) => sum + n, 0);
      if (totalAcrossColumns >= topLevelBulletCount * 0.8) {
        denseBulletsTitle = `Slide contains ${topLevelBulletCount} top-level bullets (${perColumn.join("+")} across ${perColumn.length} columns).`;
      }
    }
    findings.push(
      buildFinding(
        slide,
        "dense-bullets",
        severity,
        denseBulletsTitle,
        "Split the list into multiple slides or group the bullets into a smaller number of takeaways.",
      ),
    );
  }

  if (figureCount > 0 && (topLevelBulletCount >= 6 || textLines.length >= 6)) {
    const densityDetail =
      topLevelBulletCount >= 6
        ? `${topLevelBulletCount} bullets`
        : `${textLines.length} text lines`;
    findings.push(
      buildFinding(
        slide,
        "figure-text-density",
        severity,
        `Slide combines a visual with ${densityDetail} of supporting text.`,
        "Let the figure carry more of the explanation and move extra text to speaker notes or another slide.",
      ),
    );
  }

  if (
    (tableMetrics.columns >= 5 && tableMetrics.rows >= 3) ||
    (slide.raw.includes('class="col"') && topLevelBulletCount >= 10)
  ) {
    findings.push(
      buildFinding(
        slide,
        "comparison-overpacked",
        severity,
        "Comparison content is likely too dense for one slide.",
        "Reduce the comparison dimensions or split the comparison into focused slides.",
      ),
    );
  }

  if (tinyTypography.count > 0) {
    const triggerLabel =
      tinyTypography.triggers.length > 0
        ? tinyTypography.triggers.join(", ")
        : "tiny text";
    findings.push(
      buildFinding(
        slide,
        "typography-drift",
        severity,
        `Slide uses tiny text styling: ${triggerLabel}.`,
        "Prefer splitting content across slides instead of shrinking the typography further.",
      ),
    );
  }

  const longBodyLine = textLines.find((line) => line.length >= 140);

  if (
    topLevelBulletCount >= 12 ||
    textLines.length >= 10 ||
    totalChars >= 600 ||
    (heading && heading.length >= 70) ||
    longBodyLine
  ) {
    const reasons = [];
    if (topLevelBulletCount >= 12)
      reasons.push(`${topLevelBulletCount} bullets`);
    if (textLines.length >= 10) reasons.push(`${textLines.length} text lines`);
    if (totalChars >= 600) reasons.push(`${totalChars} body chars`);
    if (heading && heading.length >= 70)
      reasons.push(`${heading.length}-char heading`);
    if (longBodyLine) {
      const fromCallout = isLineFromCallout(longBodyLine, slide.raw);
      reasons.push(
        `single line ${longBodyLine.length} chars${fromCallout ? " (callout body)" : ""}`,
      );
    }
    findings.push(
      buildFinding(
        slide,
        "overflow-risk",
        severity,
        `Slide has a high overflow risk: ${reasons.join("; ")}.`,
        "Shorten the slide, trim copy, or spread the material across more slides before adjusting font size.",
      ),
    );
  }

  return {
    slide: slide.number,
    heading,
    findings,
  };
}

function validateDeckMarkdown(markdown, options = {}) {
  const slideMap = options.slideMap || buildSlideMap(markdown);
  const slides = splitSlides(markdown, { slideMap });
  const paper = isPaperDeck(markdown);
  const results = slides.map((slide) =>
    lintSlide(slide, { paper, severity: options.heuristicSeverity }),
  );
  const findings = attachSlideIdentity(
    [
      ...results.flatMap((result) => result.findings),
      ...findClassFindings(markdown, { slideMap }),
    ],
    slideMap,
  );
  return {
    slideCount: slides.length,
    paper,
    slides: results,
    findings,
  };
}

function formatFindingLine(finding) {
  const label = finding.severity === "info" ? "hint" : finding.severity;
  return `[${label}] ${formatSlideLabel(finding)} ${finding.ruleId}: ${finding.title} ${finding.suggestion}`;
}

function formatSummary(deckPath, result, options = {}) {
  const { showHints = false } = options;
  const relativeDeckPath = deckPath
    ? path.relative(process.cwd(), deckPath)
    : "stdin";
  const counts = countFindings(result.findings);
  const lines = [
    `Deck: ${relativeDeckPath}`,
    `Slides: ${result.slideCount}`,
    `Visual check: ${describeVisualCheck(result.visualCheck)}`,
    `Findings: ${counts.errors + counts.warnings} (errors: ${counts.errors}, warnings: ${counts.warnings})`,
  ];
  if (counts.hints > 0) {
    lines.push(`Hints: ${counts.hints}`);
  }
  for (const error of result.artifacts?.errors || []) {
    lines.push(`Artifact error (${error.stage}): ${error.message}`);
  }

  const shown = result.findings.filter(
    (finding) => showHints || finding.severity !== "info",
  );
  if (shown.length > 0) {
    lines.push("");
    for (const finding of shown) lines.push(formatFindingLine(finding));
  }

  if (!showHints && counts.hints > 0) {
    lines.push("");
    lines.push(
      `${counts.hints} source-heuristic hint(s) hidden; hints never fail validation. Re-run with --hints to list them.`,
    );
  }

  return `${lines.join("\n")}\n`;
}

function toSarifLevel(severity) {
  if (severity === "error") return "error";
  if (severity === "warning") return "warning";
  return "note";
}

function buildSarifReport(deckPath, result) {
  const artifactUri = deckPath
    ? path.relative(process.cwd(), deckPath)
    : "stdin";
  const rules = new Map();

  for (const finding of result.findings) {
    if (!rules.has(finding.ruleId)) {
      rules.set(finding.ruleId, {
        id: finding.ruleId,
        name: finding.ruleId,
        shortDescription: { text: finding.title },
        fullDescription: { text: finding.suggestion },
      });
    }
  }

  return {
    version: "2.1.0",
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    runs: [
      {
        tool: {
          driver: {
            name: "marpx-validator",
            rules: [...rules.values()],
          },
        },
        properties: {
          visualCheck: result.visualCheck || { status: "not-run" },
          artifactErrors: result.artifacts?.errors || [],
        },
        results: result.findings.map((finding) => ({
          ruleId: finding.ruleId,
          level: toSarifLevel(finding.severity),
          message: {
            text: `${formatSlideLabel(finding, "Slide")}: ${finding.title} ${finding.suggestion}`,
          },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: artifactUri },
                region: { startLine: finding.line || 1 },
              },
              logicalLocations: [
                {
                  name: `Slide ${finding.slide}`,
                  fullyQualifiedName: `slide.${finding.slide}`,
                },
              ],
            },
          ],
          properties: {
            slide: finding.slide,
            renderedSlide: finding.renderedSlide ?? null,
            sectionId: finding.sectionId ?? null,
            page: finding.page ?? null,
            line: finding.line ?? null,
            severity: finding.severity,
            source: finding.source,
            suggestion: finding.suggestion,
            ...(finding.source === "classes"
              ? {
                  className: finding.className,
                  reason: finding.reason,
                  unknownReasons: finding.unknownReasons,
                  candidates: finding.candidates,
                }
              : {}),
          },
        })),
      },
    ],
  };
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

/**
 * Export report screenshots with `marp --images`. Marp numbers the images by
 * rendered position, so each requested Markdown slide index is resolved
 * through the slide map; hidden slides have no image and are skipped. The
 * copied screenshot is named after the Markdown slide index the findings use.
 */
function defaultImageExporter({ deckPath, reportDir, slideNumbers, slideMap }) {
  if (slideNumbers.length === 0) return [];
  const map =
    slideMap || buildSlideMap(fs.readFileSync(deckPath, "utf8"));

  const repoRoot = path.resolve(__dirname, "..");
  const tempRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "marp-agent-validator-"),
  );
  const tempDeckDir = path.join(tempRoot, "deck");
  const screenshotsDir = path.join(reportDir, "screenshots");
  const copiedDeckDir = path.join(
    tempDeckDir,
    path.basename(path.dirname(deckPath)),
  );
  const copiedDeckPath = path.join(copiedDeckDir, path.basename(deckPath));

  try {
    ensureDir(tempDeckDir);
    if (process.env.MARP_AGENT_VAULT_RENDER === "distribution") {
      fs.cpSync(path.dirname(deckPath), copiedDeckDir, { recursive: true });
    } else {
      copyDeckForRender(deckPath, copiedDeckDir);
    }

    const marpCommand = getMarpCommand(repoRoot, [
      "--images",
      "png",
      "--allow-local-files",
      "--config-file",
      path.join(repoRoot, "marp.config.js"),
      ...marpBrowserArgs({ repoRoot }),
      copiedDeckPath,
    ]);
    runConversionSync(marpCommand.file, marpCommand.args, {
      cwd: copiedDeckDir,
      encoding: "utf8",
      stdio: "pipe",
    });

    ensureDir(screenshotsDir);
    const sourcePrefix = path.basename(deckPath, path.extname(deckPath));
    const artifacts = [];
    for (const slideNumber of slideNumbers) {
      const renderedSlide = findSlide(map, slideNumber)?.renderedSlide;
      if (!renderedSlide) continue;
      const sourceImage = path.join(
        copiedDeckDir,
        `${sourcePrefix}.${String(renderedSlide).padStart(3, "0")}.png`,
      );
      const destination = path.join(
        screenshotsDir,
        `slide-${String(slideNumber).padStart(3, "0")}.png`,
      );
      if (fs.existsSync(sourceImage)) {
        fs.copyFileSync(sourceImage, destination);
        artifacts.push(destination);
      }
    }

    return artifacts;
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

function writeArtifacts(result, options = {}) {
  const {
    deckPath,
    reportDir,
    imageExporter = defaultImageExporter,
    slideMap,
    sourcePath = deckPath,
    guardArtifactOutput,
  } = options;
  if (!reportDir) return { reportFiles: [], screenshotFiles: [] };

  const artifacts = { reportFiles: [], screenshotFiles: [], errors: [] };
  try {
    guardArtifactOutput?.(reportDir);
    ensureDir(reportDir);
  } catch (error) {
    artifacts.errors.push({ stage: "report", message: error.message });
    return artifacts;
  }
  const summaryPath = path.join(reportDir, "report.md");
  const jsonPath = path.join(reportDir, "report.json");
  const slideNumbers = [
    ...new Set(
      result.findings
        .filter((finding) => finding.severity !== "info")
        .map((finding) => finding.slide),
    ),
  ];

  try {
    artifacts.screenshotFiles = imageExporter({
      deckPath,
      reportDir,
      slideNumbers,
      slideMap,
    });
  } catch (error) {
    artifacts.errors.push({ stage: "screenshots", message: error.message });
  }
  const { screenshotFiles } = artifacts;
  const counts = countFindings(result.findings);
  const report = {
    deckPath: sourcePath,
    slideCount: result.slideCount,
    visualCheck: result.visualCheck || { status: "not-run" },
    counts,
    findings: result.findings,
    artifactErrors: artifacts.errors,
    screenshots: screenshotFiles.map((filePath) =>
      path.relative(reportDir, filePath),
    ),
  };

  const markdownLines = [
    "# Deck Validation Report",
    "",
    `- Deck: ${sourcePath}`,
    `- Slides: ${result.slideCount}`,
    `- Visual check: ${describeVisualCheck(result.visualCheck)}`,
    `- Findings: ${counts.errors + counts.warnings} (errors: ${counts.errors}, warnings: ${counts.warnings})`,
    `- Hints: ${counts.hints}`,
    "",
    "## Findings",
    "",
  ];

  const blocking = result.findings.filter(
    (finding) => finding.severity !== "info",
  );
  const hints = result.findings.filter(
    (finding) => finding.severity === "info",
  );
  if (blocking.length === 0) {
    markdownLines.push("No findings.");
  } else {
    for (const finding of blocking) {
      markdownLines.push(
        `- ${formatSlideLabel(finding, "Slide")} \`${finding.ruleId}\` (${finding.severity}): ${finding.title} ${finding.suggestion}`,
      );
    }
  }

  if (hints.length > 0) {
    markdownLines.push("");
    markdownLines.push("## Hints");
    markdownLines.push("");
    markdownLines.push(
      "Source heuristics that did not correspond to a measured defect. Judge them against the rendered slides.",
    );
    markdownLines.push("");
    for (const finding of hints) {
      markdownLines.push(
        `- ${formatSlideLabel(finding, "Slide")} \`${finding.ruleId}\`: ${finding.title}`,
      );
    }
  }

  if (screenshotFiles.length > 0) {
    markdownLines.push("");
    markdownLines.push("## Screenshots");
    markdownLines.push("");
    for (const screenshot of screenshotFiles) {
      markdownLines.push(`- ${path.relative(reportDir, screenshot)}`);
    }
  }

  markdownLines.push("");

  for (const error of artifacts.errors) {
    markdownLines.push(`Artifact error (${error.stage}): ${error.message}`);
  }
  for (const [filePath, content] of [
    [summaryPath, () => `${markdownLines.join("\n").trimEnd()}\n`],
    [jsonPath, () => `${JSON.stringify(report, null, 2)}\n`],
  ]) {
    try {
      fs.writeFileSync(filePath, content());
      artifacts.reportFiles.push(filePath);
    } catch (error) {
      artifacts.errors.push({ stage: "report", message: error.message });
    }
  }
  return artifacts;
}

function describeMissingAsset(item) {
  if (item.reason !== "broken symlink") {
    return `${item.reference} (${item.reason})`;
  }
  const link = item.link ? ` ${item.link}` : "";
  return `${item.reference} (broken symlink${link} -> ${item.target})`;
}

/**
 * Merge the source-level file check with rendered media failures into one
 * `missing-asset` error per slide (ISS-0024). A reference the file check
 * already reports is not repeated from the render. The finding's source is
 * "render" only when every item came from the render (for example an image
 * that exists but cannot be decoded); otherwise it is "files".
 */
function buildMissingAssetFindings(fileResults, renderedSlides = []) {
  const bySlide = new Map();
  const itemsFor = (slideNumber) => {
    if (!bySlide.has(slideNumber)) bySlide.set(slideNumber, []);
    return bySlide.get(slideNumber);
  };

  for (const { slideNumber, missing } of fileResults) {
    for (const item of missing) {
      itemsFor(slideNumber).push({ ...item, source: "files" });
    }
  }
  for (const slideAudit of renderedSlides) {
    for (const item of slideAudit.missingMedia || []) {
      const items = itemsFor(slideAudit.slideNumber);
      const duplicate = items.some(
        (existing) =>
          (existing.path && item.path && existing.path === item.path) ||
          existing.reference === item.reference,
      );
      if (!duplicate) items.push({ ...item, source: "render" });
    }
  }

  const findings = [];
  for (const [slideNumber, items] of bySlide) {
    if (items.length === 0) continue;
    const source = items.every((item) => item.source === "render")
      ? "render"
      : "files";
    findings.push(
      buildFinding(
        { number: slideNumber },
        "missing-asset",
        "error",
        `Media referenced by the slide did not load: ${items.map(describeMissingAsset).join(", ")}.`,
        "Restore the file or fix the reference; repoint a broken symlink at an existing file inside the repository.",
        source,
      ),
    );
  }
  return findings;
}

/**
 * Heuristic-only validation, used when rendering is unavailable. Findings are
 * warnings and the result records why the visual check did not run.
 */
function validateDeckFile(deckPath, options = {}) {
  const markdown = fs.readFileSync(deckPath, "utf8");
  const slideMap = buildSlideMap(markdown);
  const result = {
    ...validateDeckMarkdown(markdown, {
      heuristicSeverity: HEURISTIC_SEVERITY.fallback,
      slideMap,
    }),
    visualCheck: options.visualCheck || {
      status: "skipped",
      reason: "visual check was not attempted",
    },
  };
  // The file check needs no browser, so missing media still fail the run.
  result.findings.push(
    ...buildMissingAssetFindings(
      findMissingAssets(deckPath, markdown, { slideMap }),
    ),
  );
  result.findings = attachSlideIdentity(result.findings, slideMap);
  result.findings.sort((a, b) => a.slide - b.slide);
  const artifacts = writeArtifacts(result, {
    deckPath,
    reportDir: options.reportDir,
    imageExporter: options.imageExporter,
    slideMap,
  });

  return {
    ...result,
    artifacts,
  };
}

function formatClippedTitle(slideAudit) {
  const parts = slideAudit.clipped
    .slice(0, 3)
    .map((item) => `${item.label} (${item.edge} ${item.overflowPx}px)`);
  const more =
    slideAudit.clipped.length > 3
      ? ` and ${slideAudit.clipped.length - 3} more`
      : "";
  return `Visible content extends past the slide edge by up to ${slideAudit.maxOverflowPx}px: ${parts.join(", ")}${more}.`;
}

function formatOverlapTitle(slideAudit) {
  const parts = slideAudit.overlaps
    .slice(0, 3)
    .map((item) => `${item.first} and ${item.second} (${item.overlapPx}px)`);
  const more =
    slideAudit.overlaps.length > 3
      ? ` and ${slideAudit.overlaps.length - 3} more`
      : "";
  return `Text overlaps other content by up to ${slideAudit.maxOverlapPx}px: ${parts.join(", ")}${more}.`;
}

function formatCrowdedTitle(slideAudit) {
  const parts = slideAudit.crowded
    .slice(0, 3)
    .map((item) => `${item.label} (${item.edge} ${item.gapPx}px)`);
  const more =
    slideAudit.crowded.length > 3
      ? ` and ${slideAudit.crowded.length - 3} more`
      : "";
  return `Content sits within the ${slideAudit.safeMarginPx}px safe margin of the slide edge: ${parts.join(", ")}${more}.`;
}

function formatSmallTextTitle(slideAudit) {
  const kind = (item) => (item.secondary ? "secondary" : "body");
  const parts = slideAudit.smallText
    .slice(0, 3)
    .map((item) => `${item.label} (${item.fontPx}px ${kind(item)})`);
  const more =
    slideAudit.smallText.length > 3
      ? ` and ${slideAudit.smallText.length - 3} more`
      : "";
  const floors = slideAudit.textFloorPx
    ? ` (${slideAudit.textFloorPx.body}px body, ${slideAudit.textFloorPx.secondary}px secondary)`
    : "";
  return `Text renders below the readable size floor${floors}: ${parts.join(", ")}${more}.`;
}

const FONT_WEIGHT_LABELS = {
  400: "regular (400)",
  700: "bold (700)",
};

/**
 * One deck-level advisory when rendered text depends on Noto Sans JP but the
 * browser cannot load a matching local face. This is deliberately a warning:
 * fallback fonts may render the deck, and a missing recommended font is not a
 * visible defect. It therefore never fails validation, including strict mode.
 */
function buildMissingNotoSansJpFinding(fontCheck, slideNumber) {
  if (
    !fontCheck ||
    fontCheck.status !== "checked" ||
    fontCheck.usedByRender !== true ||
    !Array.isArray(fontCheck.missingWeights) ||
    fontCheck.missingWeights.length === 0
  ) {
    return null;
  }
  const weights = fontCheck.missingWeights
    .map((weight) => FONT_WEIGHT_LABELS[weight] || `weight ${weight}`)
    .join(" and ");
  return {
    ...buildFinding(
      { number: slideNumber },
      "missing-noto-sans-jp",
      "warning",
      `The rendered font stack uses Noto Sans JP, but no local face could be loaded for ${weights}.`,
      "Install Noto Sans JP locally with regular and bold weights (a variable font covering both is sufficient), or replace the deck font stack with an available custom font.",
      "render",
    ),
    fontFamily: "Noto Sans JP",
    missingWeights: fontCheck.missingWeights,
  };
}

const RENDER_ERROR_RULES = {
  math: {
    ruleId: "math-render-error",
    noun: "Math",
    namesEngine: true,
    suggestion:
      "Fix the TeX of the listed formula (balance braces, close environments, use commands the configured math engine supports); in a Mermaid label, fix the $...$ math inside the label.",
  },
  diagram: {
    ruleId: "diagram-render-error",
    noun: "A Mermaid diagram",
    suggestion:
      "Fix the Mermaid source so it parses (start with a supported header such as `flowchart LR` and check the node and edge syntax); the slide currently shows the diagram source instead of the diagram.",
  },
};

const RENDER_ENGINE_NAMES = {
  katex: "KaTeX",
  mathjax: "MathJax",
  mermaid: "Mermaid",
  d2: "D2",
};

function formatRenderErrorTitle(rule, errors) {
  const total = errors.reduce((sum, item) => sum + (item.count || 1), 0);
  const parts = errors.slice(0, 3).map((item) => {
    const engine = RENDER_ENGINE_NAMES[item.engine] || item.engine;
    const message = (item.message || "render failed").replace(/\.$/, "");
    // Math may come from two engines on one slide (body KaTeX, MathJax in a
    // Mermaid label); a diagram's engine is already in the rule's noun.
    const detail =
      !rule.namesEngine ||
      message.toLowerCase().startsWith(engine.toLowerCase())
        ? message
        : `${engine}: ${message}`;
    const times = item.count > 1 ? ` x${item.count}` : "";
    return item.source
      ? `"${item.source}" (${detail})${times}`
      : `${detail}${times}`;
  });
  const more = errors.length > 3 ? `; and ${errors.length - 3} more` : "";
  const where = total > 1 ? ` in ${total} places` : "";
  return `${rule.noun} failed to render${where}: ${parts.join("; ")}${more}.`;
}

/**
 * One `math-render-error` or `diagram-render-error` per slide and kind for
 * math and diagrams the browser rendered as an error (src/visual-overflow.js).
 */
function buildRenderErrorFindings(renderedSlides) {
  const findings = [];
  for (const slideAudit of renderedSlides) {
    for (const [kind, rule] of Object.entries(RENDER_ERROR_RULES)) {
      const errors = (slideAudit.renderErrors || []).filter(
        (item) => item.kind === kind,
      );
      if (errors.length === 0) continue;
      const effectiveRule = kind === "diagram" && errors.some(error => error.engine === "d2")
        ? { ...rule, noun: "A diagram", namesEngine: true, suggestion: "Fix the listed diagram source or install its supported renderer; check the original Markdown line." }
        : rule;
      findings.push(
        buildFinding(
          { number: slideAudit.slideNumber },
          rule.ruleId,
          "error",
          formatRenderErrorTitle(effectiveRule, errors),
          effectiveRule.suggestion,
          "render",
        ),
      );
    }
  }
  return findings;
}

// Source heuristics that a successful render answers directly, so they are
// dropped instead of reported as hints: the clipping check replaces
// `overflow-risk` and the rendered font size check replaces `typography-drift`
// (ISS-0022).
const SUPERSEDED_BY_RENDER = new Set(["overflow-risk", "typography-drift"]);

/**
 * Validate a deck by rendering it and measuring visible defects (ADR-0001).
 * When the render succeeds, measured defects are errors and source heuristics
 * become hints; `overflow-risk` and `typography-drift` are dropped because the
 * measurement answers them directly. When rendering is unavailable,
 * heuristics are reported as warnings and `visualCheck.status` is "skipped".
 */
async function validateDeckWithVisualCheck(deckPath, options = {}) {
  const {
    measureRenderedSlides: defaultMeasureRenderedSlides,
  } = require("./visual-overflow");
  const measureRenderedSlides =
    options.measureRenderedSlides || defaultMeasureRenderedSlides;

  const markdown = fs.readFileSync(deckPath, "utf8");
  // One slide map numbers heuristic, rendered, and file-check findings alike.
  const slideMap = options.slideMap ?? buildSlideMap(markdown);
  const measurement = await measureRenderedSlides(deckPath, {
    onDiagnostic: options.onDiagnostic,
    strictVisual: options.strictVisual,
    slideMap,
  });
  const measured = measurement.status === "measured";

  const result = validateDeckMarkdown(markdown, {
    heuristicSeverity: measured
      ? HEURISTIC_SEVERITY.measured
      : HEURISTIC_SEVERITY.fallback,
    slideMap,
  });
  result.visualCheck = measured
    ? {
        status: "measured",
        ...(measurement.fontCheck ? { fontCheck: measurement.fontCheck } : {}),
      }
    : { status: "skipped", reason: measurement.reason };

  if (measured) {
    result.findings = result.findings.filter(
      (finding) => !SUPERSEDED_BY_RENDER.has(finding.ruleId),
    );
    const fontFinding = buildMissingNotoSansJpFinding(
      measurement.fontCheck,
      measurement.slides[0]?.slideNumber || 1,
    );
    if (fontFinding) result.findings.push(fontFinding);
    for (const slideAudit of measurement.slides) {
      if (slideAudit.codeOverflow?.length) {
        const details = slideAudit.codeOverflow.map(({ block, horizontalPx, verticalPx }) => {
          const axes = [];
          if (horizontalPx) axes.push(`${horizontalPx}px horizontal`);
          if (verticalPx) axes.push(`${verticalPx}px vertical`);
          return `block ${block} (${axes.join(", ")})`;
        });
        result.findings.push(buildFinding(
          { number: slideAudit.slideNumber },
          "code-export-overflow",
          "warning",
          `Static exports cut off code in ${details.join(", ")}.`,
          "Wrap long lines or split the code across slides before exporting.",
          "render",
        ));
      }
      if (slideAudit.collapsedMedia?.length) {
        const details = slideAudit.collapsedMedia.map(({ label, axis }) => `${label} (0px ${axis})`);
        result.findings.push(buildFinding(
          { number: slideAudit.slideNumber },
          "figure-media-collapsed",
          "error",
          `Loaded media collapsed with its figure: ${details.join(", ")}.`,
          "Find the listed media on this slide and give its figure space on the collapsed axis. If a lab .col row should fill the remaining body height, change its class from \"col\" to \"col fill\", then rerun validation.",
          "render",
        ));
      }
      if (slideAudit.scrollable?.maxScrollTop > 2) {
        result.findings.push(
          buildFinding(
            { number: slideAudit.slideNumber },
            "scroll-export-overflow",
            "warning",
            "The scrollable body extends beyond its initial viewport; PDF, PPTX, image exports and printing show only the initial viewport.",
            "Use the interactive HTML presentation to reach the full body, or split this slide before making a complete static handout.",
            "render",
          ),
        );
      }
      if (slideAudit.clipped.length === 0) continue;
      result.findings.push(
        buildFinding(
          { number: slideAudit.slideNumber },
          "content-clipped",
          "error",
          formatClippedTitle(slideAudit),
          "Resize or move the listed elements, trim the slide, or split it so everything fits inside the canvas.",
          "render",
        ),
      );
    }
    for (const slideAudit of measurement.slides) {
      if (!slideAudit.overlaps || slideAudit.overlaps.length === 0) continue;
      result.findings.push(
        buildFinding(
          { number: slideAudit.slideNumber },
          "text-overlap",
          "error",
          formatOverlapTitle(slideAudit),
          "Separate the colliding elements: trim or split the slide so the flow ends above the footnote or figure, or move the positioned element; do not shrink text or line spacing to make room.",
          "render",
        ),
      );
    }
    for (const slideAudit of measurement.slides) {
      if (!slideAudit.crowded || slideAudit.crowded.length === 0) continue;
      result.findings.push(
        buildFinding(
          { number: slideAudit.slideNumber },
          "edge-crowding",
          "warning",
          formatCrowdedTitle(slideAudit),
          "Leave breathing room at the edge: trim or rebalance the content, or move the element inward.",
          "render",
        ),
      );
    }
    for (const slideAudit of measurement.slides) {
      if (!slideAudit.smallText || slideAudit.smallText.length === 0) continue;
      result.findings.push(
        buildFinding(
          { number: slideAudit.slideNumber },
          "text-too-small",
          "error",
          formatSmallTextTitle(slideAudit),
          "Raise the listed text to at least the floor by removing the font-size override, transform, or tiny utility class; if the slide then overflows, split it or move detail to speaker notes instead of shrinking other text.",
          "render",
        ),
      );
    }
    result.findings.push(...buildRenderErrorFindings(measurement.slides.map(audit => ({
      ...audit,
      renderErrors: (audit.renderErrors || []).filter(error =>
        error.engine !== "d2" ||
        !(measurement.d2Diagnostics || []).some(diagnostic => diagnostic.slide === audit.slideNumber),
      ),
    }))));
  }

  // Compiler errors are known from the rendered HTML even if the browser
  // could not launch. Do not compile again or turn them into source hints.
  for (const diagnostic of measurement.d2Diagnostics || []) {
    result.findings.push({
      ...buildFinding(
        { number: diagnostic.slide },
        "diagram-render-error",
        "error",
        `D2 failed to render at line ${diagnostic.line}: ${diagnostic.message}`,
        "Fix the D2 diagnostic at the original Markdown line, then render again.",
        "render",
      ),
      engine: "d2",
      code: diagnostic.code,
      line: diagnostic.line,
    });
  }

  // The file check runs whether or not the render succeeded; rendered media
  // failures add what it cannot see, such as files that fail to decode.
  result.findings.push(
    ...buildMissingAssetFindings(
      findMissingAssets(deckPath, markdown, { slideMap }),
      measured ? measurement.slides : [],
    ),
  );
  result.findings = attachSlideIdentity(result.findings, slideMap);

  // Sort findings by slide number for consistent output
  result.findings.sort((a, b) => a.slide - b.slide);

  const artifacts = writeArtifacts(result, {
    deckPath,
    sourcePath: options.sourcePath,
    guardArtifactOutput: options.guardArtifactOutput,
    reportDir: options.reportDir,
    imageExporter: options.imageExporter,
    slideMap,
  });

  return {
    ...result,
    artifacts,
  };
}

module.exports = {
  HEURISTIC_SEVERITY,
  attachSlideIdentity,
  countFindings,
  defaultImageExporter,
  buildSarifReport,
  exitCodeFor,
  formatSummary,
  isPaperDeck,
  splitSlides,
  validateDeckFile,
  validateDeckMarkdown,
  validateDeckWithVisualCheck,
  writeArtifacts,
};
