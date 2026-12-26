// The gallery contains rendered pixels and diagnostic labels only. It can be
// opened offline without the source deck, its scripts, or the original media.
function difference(now, base, unit) {
  if (now === null || base === null || now === base) return "";
  const change = Math.round((now - base) * 10) / 10;
  return `<small>${change > 0 ? "+" : ""}${change}${unit}</small>`;
}

function card(variant, baseline, image, label) {
  const { theme, headingLines, figures, largestFigurePercent, codeOverflow, findings } = variant;
  const lines = headingLines ? `${headingLines} ${headingLines === 1 ? "line" : "lines"}` : "—";
  const area = largestFigurePercent === null ? "—" : largestFigurePercent + "%";
  const details = figures.map((f, i) =>
    `Figure ${i + 1} · ${f.widthPx} × ${f.heightPx} px · ${f.areaPercent}%`);
  const code = codeOverflow.map(({ block, horizontalPx, verticalPx }) =>
    `Block ${block} · ${horizontalPx} px across · ${verticalPx} px down`);
  const flags = findings.map(({ severity, ruleId }) =>
    `<span class="flag ${severity}">${severity} · ${ruleId}</span>`);
  return `<article>
    <header><h2>${theme}</h2>${variant === baseline ? "<span>Reference</span>" : ""}</header>
    <button type="button" class="preview" aria-label="Enlarge ${theme}, ${label}">
      <img loading="lazy" alt="${theme}, ${label}" src="data:image/png;base64,${image}">
    </button>
    <dl>
      <div><dt>Heading</dt><dd>${lines} ${difference(headingLines, baseline.headingLines, "")}</dd></div>
      <div><dt>Largest figure</dt><dd>${area} ${difference(largestFigurePercent, baseline.largestFigurePercent, " pp")}</dd></div>
      <div><dt>Clipped code</dt><dd>${code.length || "None"}</dd></div>
    </dl>
    ${flags.length ? `<div class="flags">${flags.join("")}</div>` : ""}
    ${details.length || code.length ? `<details><summary>Measurements</summary>${[...details, ...code].map((row) => `<p>${row}</p>`).join("")}</details>` : ""}
  </article>`;
}

function galleryControls() {
  const slides = Array.from(document.querySelectorAll("section"));
  const picker = document.querySelector("#slide");
  const previous = document.querySelector("#previous");
  const next = document.querySelector("#next");
  const filter = document.querySelector("#filter");
  const dialog = document.querySelector("dialog");

  function show(index) {
    picker.selectedIndex = index;
    slides.forEach((slide, i) => { slide.hidden = i !== index; });
    previous.disabled = neighbor(-1) === -1;
    next.disabled = neighbor(1) === -1;
    window.scrollTo(0, 0);
  }
  function neighbor(step) {
    for (let i = picker.selectedIndex + step; i >= 0 && i < slides.length; i += step) {
      if (!picker.options[i].disabled) return i;
    }
    return -1;
  }
  function move(step) {
    const index = neighbor(step);
    if (index !== -1) show(index);
  }
  previous.onclick = () => move(-1);
  next.onclick = () => move(1);
  picker.onchange = () => show(picker.selectedIndex);
  filter.onchange = () => {
    for (const option of picker.options) {
      option.disabled = filter.value !== "all" && !option.hasAttribute("data-" + filter.value);
      option.hidden = option.disabled;
    }
    show(picker.selectedOptions[0].disabled
      ? Array.from(picker.options).findIndex((option) => !option.disabled)
      : picker.selectedIndex);
  };
  document.addEventListener("keydown", (event) => {
    if (dialog.open || event.target.tagName === "SELECT" || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    move(event.key === "ArrowLeft" ? -1 : 1);
  });
  for (const button of document.querySelectorAll(".preview")) {
    button.onclick = () => {
      const source = button.querySelector("img");
      const enlarged = dialog.querySelector("img");
      enlarged.src = source.src;
      enlarged.alt = source.alt;
      dialog.querySelector("strong").textContent = source.alt;
      dialog.showModal();
    };
  }
  dialog.querySelector("button").onclick = () => dialog.close();
  dialog.onclick = (event) => { if (event.target === dialog) dialog.close(); };
  show(0);
}

const styles = `
* { box-sizing: border-box }
:root { color-scheme: light; font: 15px/1.45 system-ui, sans-serif; color: #192e36; background: #f1f4f4 }
body { max-width: 1680px; margin: auto; padding: 0 clamp(16px,3vw,52px) 32px }
header, nav { display: flex; align-items: center; gap: 10px }
header { justify-content: space-between }
body > header { padding: 26px 0 18px; flex-wrap: wrap }
h1, h2, p, dd, dl { margin: 0 }
h1 { display: flex; gap: 12px; align-items: center; font-size: 1.42rem; font-weight: 680; letter-spacing: -.035em }
h1::before { content: ""; width: 25px; height: 19px; border: 2px solid #007065; border-radius: 3px; box-shadow: 4px 4px #97d7c7 }
h2 { font-size: 1.1rem; font-weight: 650 }
nav { flex-wrap: wrap; justify-content: space-between; gap: 12px; margin: 0 0 20px }
nav > div { display: flex; gap: 6px; max-width: 100%; align-items: center }
button, select, summary { cursor: pointer; color: inherit; font: inherit }
button, select { background: white; border: 1px solid #b7c4c7; border-radius: 7px; padding: 8px 14px }
select { min-width: 0; font-weight: 550 }
button:hover:enabled, select:hover, summary:hover { color: #00665d; border-color: #007065 }
button:disabled { opacity: .38; cursor: default }
:focus-visible { outline: solid 3px #007065; outline-offset: 3px }
#filter { font-size: .9rem; max-width: 100% }
section { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 20px; align-items: start }
[hidden] { display: none }
article, dialog { border: 1px solid #d0dada; border-radius: 12px; padding: 0; background: white; box-shadow: 0 2px 4px #122a3210 }
article > header, dialog header { padding: 12px 18px }
article header span, .flag { padding: 3px 8px; font-size: .78rem; font-weight: 600; background: #def1ed; color: #00625a; border-radius: 4px }
.preview { display: block; background: #f5f7f7; width: 100%; border: 0; border-radius: 0; padding: 0; cursor: zoom-in; border-block: 1px solid #e0e7e7 }
.preview img { display: block; width: 100%; max-height: 66vh; object-fit: contain }
dl { display: grid; grid-template-columns: 1fr 1.3fr 1fr; gap: 10px; padding: 14px 18px; font-variant-numeric: tabular-nums }
dt, summary, body > header span, footer { color: #51666e; font-size: .86rem }
dd { margin-top: 2px; font-weight: 600 }
small { display: inline-block; color: #00665d; margin-left: 3px; font-weight: 500 }
.flags { display: flex; gap: 6px; flex-wrap: wrap; padding: 0 18px 12px }
.error { background: #ffe3df; color: #992b27 }
.warning { background: #fff0d3; color: #7a4902 }
details { border-top: 1px solid #e2e9e9; padding: 10px 18px }
details p { font-size: .86rem; margin-top: 6px }
footer { margin: 20px 0 }
dialog { width: min(96vw, 1520px); color: inherit }
dialog::backdrop { background: #0a1f29d6 }
dialog img { width: 100%; max-height: 80vh; object-fit: contain; display: block }
@media (max-width: 820px) { section { grid-template-columns: 1fr } body > header { padding-top: 18px } }
`;

function comparisonHtml({ themes, slides }, screenshots) {
  const options = [];
  const pages = [];
  let reviewCount = 0;
  const changedCount = slides.filter((s) => s.differences.length).length;
  for (const { page, slide, renderedSlide, variants, differences } of slides) {
    const label = `${page === null ? "Unnumbered" : "Page " + page} · Rendered ${renderedSlide} · Source ${slide}`;
    const review = variants.some((v) => v.headingLines > 1 || v.findings.length);
    if (review) reviewCount += 1;
    options.push(`<option${review ? " data-review" : ""}${differences.length ? " data-changed" : ""}>${label}</option>`);
    const cards = variants.map((v) =>
      card(v, variants[0], screenshots.get(`${v.theme}:${renderedSlide}`), label));
    pages.push(`<section hidden aria-label="${label}">${cards.join("")}</section>`);
  }
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'">
<title>Theme comparison · MarpAgent</title><style>${styles}</style></head>
<body>
<header><h1>Theme comparison</h1><span>${themes.length} themes · ${slides.length} ${slides.length === 1 ? "slide" : "slides"} · ${slides[0].variants[0].widthPx} × ${slides[0].variants[0].heightPx} px</span></header>
<nav aria-label="Slide navigation">
  <div><button type="button" id="previous" aria-label="Previous slide">←</button>
  <select id="slide" aria-label="Slide">${options.join("")}</select>
  <button type="button" id="next" aria-label="Next slide">→</button></div>
  <select id="filter" aria-label="Filter slides">
    <option value="all">All slides (${slides.length})</option>
    <option value="changed" ${changedCount ? "" : "disabled"}>Metric differences (${changedCount})</option>
    <option value="review" ${reviewCount ? "" : "disabled"}>Wrapped headings or findings (${reviewCount})</option>
  </select>
</nav>
<main>${pages.join("\n")}</main>
<footer>Changes are relative to ${themes[0]}. Figure area is a share of the slide. Differences use percentage points (pp).</footer>
<dialog aria-label="Enlarged slide"><header><strong></strong><button type="button">Close</button></header><img alt=""></dialog>
<script>(${galleryControls.toString()})();</script></body></html>`;
}

module.exports = { comparisonHtml };
