// Runs inside a rendered Marp page. Return only geometry and slide identity,
// never the text or URLs used to derive the metrics.
function measureThemeInPage(sections) {
  const visible = (element) =>
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true });

  function countLines(heading) {
    if (!heading || !visible(heading)) return 0;
    const fragments = [];
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.data.replaceAll("\u200b", "").trim() || !visible(node.parentElement)) continue;
      if (node.parentElement.closest("mjx-container, .katex, math, rt")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      fragments.push(...range.getClientRects());
    }
    for (const item of heading.querySelectorAll("mjx-container, .katex, math, img")) {
      if (visible(item) && !item.parentElement.closest("mjx-container, .katex")) {
        fragments.push(item.getBoundingClientRect());
      }
    }
    // One line may have many differently sized inline fragments. Group
    // rectangles whose vertical centers fall inside the same text band.
    const lines = [];
    for (const rect of fragments.sort((a, b) => a.top - b.top)) {
      if (!rect.width || !rect.height) continue;
      const center = (rect.top + rect.bottom) / 2;
      const match = lines.find((line) =>
        (center >= line.top && center <= line.bottom) ||
        (line.center >= rect.top && line.center <= rect.bottom));
      if (!match) lines.push({ top: rect.top, bottom: rect.bottom, center });
    }
    return lines.length;
  }

  function offset(position, space, scale) {
    const value = Number.parseFloat(position);
    if (!Number.isFinite(value)) return space / 2;
    return position.endsWith("%") ? (space * value) / 100 : value * scale;
  }

  // Intersect the fitted image, its content box and all clipping ancestors.
  // This excludes letterboxing inside a full-width object-fit: contain box.
  function measureFigure(element, section, canvas, scale) {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const px = (name) => (Number.parseFloat(style[name]) || 0) * scale;
    const x = rect.left + px("borderLeftWidth") + px("paddingLeft");
    const y = rect.top + px("borderTopWidth") + px("paddingTop");
    const w = rect.right - px("borderRightWidth") - px("paddingRight") - x;
    const h = rect.bottom - px("borderBottomWidth") - px("paddingBottom") - y;
    let left = Math.max(x, canvas.left);
    let top = Math.max(y, canvas.top);
    let right = Math.min(x + w, canvas.right);
    let bottom = Math.min(y + h, canvas.bottom);
    let fit = style.objectFit;
    let [posX, posY] = style.objectPosition.split(" ");
    let naturalWidth = element.naturalWidth || element.videoWidth;
    let naturalHeight = element.naturalHeight || element.videoHeight;
    if (element instanceof SVGSVGElement) {
      const { align, meetOrSlice } = element.preserveAspectRatio.baseVal;
      naturalWidth = element.viewBox.baseVal.width;
      naturalHeight = element.viewBox.baseVal.height;
      fit = align === 1 || meetOrSlice === 2 ? "fill" : "contain";
      // SVG align constants 2..10 run from xMinYMin to xMaxYMax.
      posX = ((align - 2) % 3) * 50 + "%";
      posY = Math.floor((align - 2) / 3) * 50 + "%";
    }
    if (naturalWidth && naturalHeight && ["contain", "scale-down", "none"].includes(fit)) {
      const ratio = Math.min(w / naturalWidth, h / naturalHeight);
      const factor = fit === "none" ? scale : fit === "scale-down" ? Math.min(scale, ratio) : ratio;
      const imageWidth = naturalWidth * factor;
      const imageHeight = naturalHeight * factor;
      const imageX = x + offset(posX, w - imageWidth, scale);
      const imageY = y + offset(posY, h - imageHeight, scale);
      left = Math.max(left, imageX);
      top = Math.max(top, imageY);
      right = Math.min(right, imageX + imageWidth);
      bottom = Math.min(bottom, imageY + imageHeight);
    }
    for (let node = element.parentElement; node && node !== section; node = node.parentElement) {
      const clip = getComputedStyle(node);
      const bounds = node.getBoundingClientRect();
      if (clip.overflowX !== "visible") {
        left = Math.max(left, bounds.left);
        right = Math.min(right, bounds.right);
      }
      if (clip.overflowY !== "visible") {
        top = Math.max(top, bounds.top);
        bottom = Math.min(bottom, bounds.bottom);
      }
    }
    const width = Math.max(0, right - left);
    const height = Math.max(0, bottom - top);
    return {
      widthPx: Math.round(width / scale),
      heightPx: Math.round(height / scale),
      areaPercent: Math.round((width * height * 1000) / (canvas.width * canvas.height)) / 10,
    };
  }

  return sections.map((section) => {
    const canvas = section.getBoundingClientRect();
    const scale = canvas.width / section.offsetWidth;
    const heading = section.querySelector(
      ":scope > :is(h1,h2,h3,h4,h5,h6), :scope > .toc-group > :is(h1,h2,h3,h4,h5,h6)",
    );
    const figures = [];
    for (const element of section.querySelectorAll("img, video, svg, canvas")) {
      if (element.parentElement.closest("svg") !== section.closest("svg")) continue;
      if (element.closest("header, footer, mjx-container, .katex, math, .slide-logos, .brand-row, .logos, .logo, [role=presentation]")) continue;
      if (!visible(element) || (element instanceof HTMLImageElement && !element.naturalWidth)) continue;
      figures.push(measureFigure(element, section, canvas, scale));
    }
    return {
      sectionId: section.id,
      theme: section.dataset.theme,
      widthPx: section.offsetWidth,
      heightPx: section.offsetHeight,
      headingLines: countLines(heading),
      figures,
      largestFigurePercent: figures.length ? Math.max(...figures.map((f) => f.areaPercent)) : null,
    };
  });
}

module.exports = { measureThemeInPage };
