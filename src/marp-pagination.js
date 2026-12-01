const path = require("node:path");
const { buildSlideMapForFile, findSlideByDisplayedPage, renderedSlides } = require("./slide-map");

/**
 * Resolve the page argument that `--screenshot`, serve, and `--overview`
 * accept: the displayed page number, or the rendered position when the deck
 * shows no page numbers (see findSlideByDisplayedPage in src/slide-map.js).
 * Returns { slideId, displayedPage, slide, renderedSlide } for the rendered
 * slide, where `slideId` is its `section` id, `slide` its Markdown slide index,
 * and `renderedSlide` its 1-based rendered position; or undefined when no
 * rendered slide matches. Hidden slides are never returned.
 */
function findSlideIdByDisplayedPage(deckPath, configPath, displayedPage) {
  const slideMap = buildSlideMapForFile(deckPath, { configPath });
  const entry = findSlideByDisplayedPage(slideMap, displayedPage);
  if (!entry) return undefined;
  return {
    slideId: entry.sectionId,
    displayedPage: entry.page,
    slide: entry.slide,
    renderedSlide: entry.renderedSlide,
  };
}

function resolveScreenshotTarget(deckPath, configPath, selector) {
  const rendered = /^rendered:(\d+)$/.exec(selector);
  const number = Number(rendered ? rendered[1] : selector);
  if (!Number.isInteger(number) || number < 1) {
    throw new Error("--screenshot requires a positive integer page number or rendered:N");
  }

  const map = buildSlideMapForFile(deckPath, { configPath });
  const entry = rendered ? renderedSlides(map)[number - 1] : findSlideByDisplayedPage(map, number);
  if (!entry) {
    const label = rendered ? "rendered position" : "displayed page";
    throw new Error(`${label} ${number} was not found in ${path.relative(process.cwd(), deckPath)}`);
  }
  return { slideId: entry.sectionId, suffix: rendered ? `r${number}` : `p${number}` };
}

module.exports = {
  findSlideIdByDisplayedPage,
  resolveScreenshotTarget,
};
