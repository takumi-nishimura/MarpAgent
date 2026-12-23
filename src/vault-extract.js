const fs = require("node:fs");
const path = require("node:path");
const { parseDocument } = require("htmlparser2");
const { escapeHtml } = require("markdown-it/lib/common/utils.mjs");

const { extractDeckMediaReferences } = require("./media-assets");
const { isPathInside } = require("./media-reference-graph");
const { normalizeMarkdown } = require("./markdown-input");
const { buildSlideMap, createConfiguredMarp } = require("./slide-map");

const OMITTED_ELEMENTS = new Set(["script", "style", "template", "noscript"]);
const BLOCK_ELEMENTS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "div",
  "dl",
  "dt",
  "dd",
  "figcaption",
  "figure",
  "footer",
  "header",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "td",
  "th",
  "tr",
  "ul",
]);

function htmlText(nodes) {
  return nodes
    .map((node) => {
      if (node.type === "text") return node.data;
      if (!node.children || OMITTED_ELEMENTS.has(node.name)) return "";
      if (node.name === "br") return "\n";
      const text = htmlText(node.children);
      return BLOCK_ELEMENTS.has(node.name) ? `\n${text}\n` : text;
    })
    .join("");
}

function inlineHtml(tokens) {
  return tokens
    .map(({ type, content }) => {
      switch (type) {
        case "html_inline":
          return content;
        case "softbreak":
        case "hardbreak":
          return "\n";
        case "text":
        case "code_inline":
        case "marp_emoji":
        case "marp_math_inline":
          return escapeHtml(content);
        default:
          return "";
      }
    })
    .join("");
}

function visibleText(html) {
  return htmlText(parseDocument(html).children)
    .replace(/[^\S\n]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

// Read tokens before the hide plugin removes slides and before Marp inserts
// generated headers, footers, contents, and body layout. Marpit has already
// classified directive and tooling comments at this point.
function collectSlideContent(markdown) {
  const marp = createConfiguredMarp();
  const slides = new Map();
  const tableReferences = [];
  const md = marp.markdown;
  const inlineComment = md.inline.ruler.__rules__.find(
    (rule) => rule.name === "marpit_inline_comment",
  ).fn;
  md.inline.ruler.at("marpit_inline_comment", (state, silent) => {
    const start = state.pos;
    if (!inlineComment(state, silent)) return false;
    if (!silent) {
      const prefix = state.src.slice(0, start);
      state.tokens.at(-1).meta.lineOffset = prefix.split("\n").length - 1;
    }
    return true;
  });

  md.core.ruler.before(
    "marpit_directives_apply",
    "marpagent_vault_extract",
    (state) => {
      let current;
      let slideNumber;
      let fragments = [];
      let heading = false;
      let tableRow;
      for (const token of state.tokens) {
        switch (token.type) {
          case "marpit_slide_open":
            current = { heading: null, text: "", speakerNotes: [] };
            slideNumber = token.meta.marpitSlide + 1;
            slides.set(slideNumber, current);
            fragments = [];
            break;
          case "marpit_slide_close":
            current.text = visibleText(fragments.join("\n"));
            current = undefined;
            break;
          case "github_alert_open":
            if (token.meta?.calloutTitle) fragments.push(escapeHtml(token.meta.calloutTitle));
            break;
          case "heading_open":
            heading = true;
            break;
          case "heading_close":
            heading = false;
            break;
          case "tr_open":
            tableRow = token.map?.[0];
            break;
          case "tr_close":
            tableRow = undefined;
            break;
          case "inline": {
            if (!current) break;
            const html = inlineHtml(token.children);
            if (heading && current.heading === null) {
              current.heading = visibleText(html) || null;
            }
            fragments.push(html);
            for (const child of token.children) {
              addSpeakerNote(current, child, token.map?.[0] ?? tableRow);
              // Markdown-it does not set maps on table cells, so the shared
              // media source collector skips these tokens.
              if (!token.map && tableRow !== undefined) {
                const origin = {
                  line: tableRow + 1,
                  slide: slideNumber,
                };
                if (child.type === "image") {
                  tableReferences.push({
                    ...origin,
                    reference: child.attrGet("src"),
                  });
                } else if (child.type === "html_inline") {
                  for (const { reference } of extractDeckMediaReferences(
                    child.content,
                  )) {
                    tableReferences.push({ ...origin, reference });
                  }
                }
              }
            }
            break;
          }
          case "marpit_comment":
            if (current) addSpeakerNote(current, token, token.map?.[0]);
            break;
          case "html_block":
            fragments.push(token.content);
            break;
          case "fence":
          case "code_block":
          case "marp_math_block":
          case "marp_mermaid":
            fragments.push(escapeHtml(token.content.trim()));
            break;
        }
      }
    },
  );

  md.parse(markdown, {});
  return { slides, tableReferences };
}

function addSpeakerNote(slide, token, start) {
  if (
    token.type !== "marpit_comment" ||
    !token.content ||
    token.meta.marpitCommentParsed !== undefined
  )
    return;
  slide.speakerNotes.push({
    line: start === undefined ? null : start + (token.meta.lineOffset ?? 0) + 1,
    text: token.content,
  });
}

function sourceAssetReferences(markdown, slideMap) {
  const lineStarts = [0];
  for (const match of markdown.matchAll(/\n/g))
    lineStarts.push(match.index + 1);
  let line = 1;
  let slideIndex = 0;
  return extractDeckMediaReferences(markdown).map(
    ({ reference, index, scope }) => {
      while (lineStarts[line] !== undefined && lineStarts[line] <= index)
        line++;
      while (slideMap[slideIndex]?.endLine < line) slideIndex++;
      const slide = slideMap[slideIndex];
      return {
        reference,
        line,
        slide: scope === "slide" && slide?.line <= line ? slide.slide : null,
      };
    },
  );
}

function normalizedLines(markdown) {
  return normalizeMarkdown(markdown).replace(/\r\n?/g, "\n");
}

/** Build the local index payload from line-preserving, prepared Vault input. */
function extractPreparedVault({
  source,
  markdown,
  assets,
  internalNotes,
  metadata,
}) {
  const input = normalizedLines(markdown);
  const map = buildSlideMap(input);
  const { slides, tableReferences } = collectSlideContent(input);
  return {
    schemaVersion: 1,
    source,
    metadata,
    slides: map.map(({ raw, ...identity }) => ({
      ...identity,
      ...slides.get(identity.slide),
    })),
    internalNotes,
    assets,
    assetReferences: [
      ...sourceAssetReferences(input, map),
      ...tableReferences,
    ].sort((a, b) => a.line - b.line),
  };
}

function extractVaultFile({ root, source }) {
  const requestedRoot = path.resolve(root);
  const requestedSource = path.resolve(source);
  const realRoot = fs.realpathSync.native(requestedRoot);
  if (
    !isPathInside(requestedRoot, requestedSource) &&
    !isPathInside(realRoot, requestedSource)
  ) {
    throw new Error("Source must be inside the selected Vault.");
  }
  const realSource = fs.realpathSync.native(requestedSource);
  if (!isPathInside(realRoot, realSource)) {
    throw new Error("Source symlink must resolve inside the selected Vault.");
  }
  if (!/\.md$/i.test(requestedSource) || !/\.md$/i.test(realSource)) {
    throw new Error("Source must be a Markdown .md file.");
  }

  const flags =
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;
  const fd = fs.openSync(realSource, flags);
  let markdown;
  try {
    if (!fs.fstatSync(fd).isFile())
      throw new Error("Source must be a regular file.");
    markdown = fs.readFileSync(fd, "utf8");
  } finally {
    fs.closeSync(fd);
  }

  const { prepareVaultInput } = require("./vault-input");
  const prepared = prepareVaultInput({
    root: realRoot,
    source: realSource,
    markdown,
    distribution: false,
  });
  if (
    normalizedLines(prepared.markdown).split("\n").length !==
    normalizedLines(markdown).split("\n").length
  ) {
    throw new Error("Vault preparation changed source line numbering.");
  }

  return extractPreparedVault({
    ...prepared,
    source: path.relative(realRoot, realSource).split(path.sep).join("/"),
  });
}

module.exports = { extractPreparedVault, extractVaultFile };
