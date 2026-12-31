const { test, expect } = require("@playwright/test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createConfiguredMarp } = require("../../src/slide-map");
const { measuredContrast } = require("../helpers/measured-contrast");

const themes = ["lab", "muji", "toshiba", "folio"];

function renderer(page, classes = "normal") {
  const marp = createConfiguredMarp();
  for (const name of themes) {
    marp.themeSet.add(readFileSync(join(__dirname, "../../themes", name + ".css"), "utf8"));
  }
  return async (theme, slides, inspect) => {
    const { html, css } = marp.render(`---
theme: ${theme}
class: ${classes}
paginate: true
---
${slides.join("\n\n---\n\n")}`);
    await page.setContent(`<style>body { margin: 0 } ${css}</style>${html}`);
    await page.evaluate(() => document.fonts.ready);
    if (inspect) return page.locator("section").evaluateAll(inspect);
    return page.locator("section").evaluateAll((sections) =>
      sections.map((section) => {
        const style = (selector) => getComputedStyle(section.querySelector(selector));
        const font = (selector) => {
          const s = style(selector);
          return [s.fontFamily, s.fontSize, s.fontWeight, s.lineHeight, s.letterSpacing];
        };
        const root = getComputedStyle(section);
        const body = section.querySelector(":scope > .body");
        if (!body || section.classList.contains("title") || section.querySelector(".paper-header")) {
          return [root.color, root.backgroundColor, root.fontFamily, root.fontSize, root.lineHeight,
            ...[...section.children].map((child) => {
              const s = getComputedStyle(child);
              return [s.fontFamily, s.fontSize, s.color, s.backgroundColor, s.borderBottom];
            })];
        }
        return {
          type: [font("h2"), font("p"), font("table")],
          subheadingSize: style("h3").fontSize,
          palette: [root.color, root.backgroundColor, root.getPropertyValue("--highlight"),
            style("strong").color, style("a").color, style("footer").color, style("th").backgroundColor],
          frame: [root.getPropertyValue("--padding-x"), style("header").borderBottomWidth,
            style("th").borderLeftWidth, style("th").paddingInlineStart],
          tableInk: style("table").color,
          pageInk: getComputedStyle(section, "::after").color,
        };
      }),
    );
  };
}

function prose(classes) {
  return `<!-- _class: normal ${classes} -->
<!-- _header: Context -->
<!-- _footer: Source -->

## Heading 見出し

### Subheading

Body 本文 **strong** [link](https://example.org)

| A | B |
| --- | --- |
| 1 | 2 |
| 3 | 4 |`;
}

test("body typography and palette can each come from a different built-in theme", async ({ page }) => {
  const render = renderer(page);
  const native = new Map();
  for (const theme of themes) {
    const [base, nord] = await render(theme, [prose(""), prose("nord")]);
    expect(base.type.map((font) => font[1]), theme).toEqual(["40px", "30px", "28px"]);
    expect(base.subheadingSize, theme).toBe("32.4px");
    native.set(theme, { base, nord });
  }
  const choices = themes.flatMap((type) => themes.map((palette) => ({ type, palette })));
  for (const theme of themes) {
    const slides = choices.map(({ type, palette }) => prose(`type-${type} palette-${palette}`));
    const actual = await render(theme, [...slides, prose("type-folio nord"), prose("palette-folio"), prose("")]);
    for (const [index, { type, palette }] of choices.entries()) {
      const entry = actual[index];
      const label = `${theme} with type-${type} and palette-${palette}`;
      expect(entry.type, label).toEqual(native.get(type).base.type);
      expect(entry.subheadingSize, label).toBe("32.4px");
      expect(entry.palette, label).toEqual(native.get(palette).base.palette);
      expect(entry.frame, label).toEqual(native.get(theme).base.frame);
      expect(entry.tableInk, label).toEqual(entry.palette[0]);
      expect(entry.pageInk, label).toEqual(entry.palette[5]);
    }
    expect(actual.at(-3).type).toEqual(native.get("folio").base.type);
    expect(actual.at(-3).palette).toEqual(native.get(theme).nord.palette);
    expect(actual.at(-2).type).toEqual(native.get(theme).base.type);
    expect(actual.at(-1)).toEqual(native.get(theme).base);
  }
});

test("local choices on covers and centered contents leave the deck defaults intact", async ({ page }) => {
  const render = renderer(page, "normal type-folio palette-muji");
  const slides = [
    "<!-- _class: title cover-toshiba -->\n# Opening",
    "<!-- _class: toc-center type-lab palette-folio -->\n<!-- _toc: true -->\n## Contents",
    "<!-- _header: Example -->\n## Evidence\n\nMain text",
  ];
  await render("lab", slides, () => null);
  const cover = page.locator("section.title");
  const contents = page.locator(".toc-group > h2");
  const body = page.locator("section").last();
  await expect(cover).toHaveCSS("color", "rgb(0, 0, 0)");
  await expect(contents).toHaveCSS("font-size", "40px");
  await expect(contents).toHaveCSS("color", "rgb(20, 45, 48)");
  await expect(body.locator("h2")).toHaveCSS("font-family", /Noto Serif JP/);
  await expect(body.locator("h2")).toHaveCSS("font-size", "40px");
  await expect(body.locator("p")).toHaveCSS("font-size", "30px");
  await expect(body.locator("p")).toHaveCSS("color", "rgb(60, 60, 67)");
});

test("a code row follows the selected reading size and surrounding projection scale", async ({ page }) => {
  const render = renderer(page);
  const example = (choice) => `<!-- _class: normal ${choice} -->
## Code

<!-- columns: 3:2 -->

~~~text
signal = record()
~~~

<!-- column -->

Read the result.

<!-- /columns -->

Conclusion.`;
  const sizes = (sections) => sections.map((section) =>
    ["h2", ".marpagent-column p", "pre > code", ".body > p"].map((selector) =>
      getComputedStyle(section.querySelector(selector)).fontSize));
  const expected = [];
  for (const theme of themes) expected.push(...await render(theme, [example("")], sizes));
  for (const theme of themes) {
    const actual = await render(theme, themes.map((type) => example(`type-${type}`)), sizes);
    expect(actual, theme).toEqual(expected);
  }
});

async function assertContrast(page, selector) {
  const items = await page.locator(selector).all();
  expect(items.length).toBeGreaterThan(0);
  const samples = await Promise.all(items.map((item) => item.evaluate(measuredContrast)));
  for (const { foreground, background, ratio } of samples) {
    expect(ratio, `${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
  }
}

test("inverted palettes keep table and navigation text on the dark surface", async ({ page }) => {
  const render = renderer(page);
  for (const theme of themes) {
    const slides = themes.map((palette) => prose(`palette-${palette} invert`));
    const actual = await render(theme, slides);
    for (const item of actual) {
      expect(item.tableInk).toBe(item.palette[0]);
      expect(item.pageInk).toBe(item.palette[5]);
    }
    await assertContrast(page, "section :is(h2, strong, a, footer, th, td)");
  }
});

test("existing dark schemes keep table rows readable with or without a type choice", async ({ page }) => {
  const render = renderer(page);
  for (const theme of themes) {
    const schemes = ["invert", "nord", "dracula", "one-dark", "neogaia"];
    await render(theme, schemes.flatMap((scheme) => [prose(scheme), prose(scheme + " type-folio")]));
    await assertContrast(page, "section :is(th, td)");
  }
});

test("body choices leave covers, papers, scrolling and legacy flow alone", async ({ page }) => {
  const render = renderer(page);
  for (const theme of themes) {
    const examples = [
      "title cover-muji -->\n# Cover\n\nAuthor",
      "normal -->\n<header class=\"paper-header\">Research</header>\n\n## Paper",
      "normal -->\n<!-- _scroll: true -->\n## Appendix\n\nA long table",
      "normal -->\n<!-- _autoBody: false -->\n## Legacy\n\nBody",
    ];
    for (const example of examples) {
      const [reference, actual] = await render(theme,
        ["", "type-folio palette-muji "].map((choice) => `<!-- _class: ${choice}${example}`));
      expect(actual, `${theme}: ${example}`).toEqual(reference);
    }
  }
});

test("ordinary headings, tables and captions keep the same frame without page numbers", async ({ page }) => {
  const render = renderer(page);
  const offsets = { lab: 32, folio: 34, muji: 30, toshiba: 26 };
  for (const theme of themes) {
    const content = `## Evidence

| Condition | Score |
| --- | ---: |
| A | 12 |

<figure><figcaption>Measurement</figcaption></figure>`;
    const [regular, unnumbered] = await render(theme, [content, "<!-- _paginate: skip -->\n" + content],
      (slides) => slides.map((slide) => {
        const heading = slide.querySelector("h2").getBoundingClientRect();
        const th = getComputedStyle(slide.querySelector("th"));
        return {
          top: heading.top - slide.getBoundingClientRect().top,
          inset: th.paddingLeft,
          fill: th.backgroundColor,
          caption: getComputedStyle(slide.querySelector("figcaption")).textAlign,
        };
      }));
    expect(regular, theme).toEqual(unnumbered);
    expect(regular.top, theme).toBeCloseTo(offsets[theme], 1);
    expect(regular.inset, theme).toBe(theme === "toshiba" ? "10px" : "0px");
    expect(regular.fill, theme).toBe(theme === "toshiba" ? "rgb(230, 238, 246)" : "rgba(0, 0, 0, 0)");
    expect(regular.caption, theme).toBe(theme === "folio" ? "center" : "start");
  }
});

test("a portrait before the page heading preserves the common projection size", async ({ page }) => {
  const render = renderer(page);
  for (const theme of themes) {
    const sizes = await render(theme, [
      '<p style="position:absolute">Portrait</p>\n\n## Heading\n\nText',
      'Intro\n\n<h2 style="font-size:35px">Custom</h2>',
    ], sections => sections.map(s => getComputedStyle(s.querySelector(".body > h2")).fontSize));
    expect(sizes, theme).toEqual(["40px", "35px"]);
  }
});

test("compact columns above a figure keep their subheadings and tighten only the gap", async ({ page }) => {
  const render = renderer(page);
  const columns = `<!-- columns: 48:52 class="text-sm" -->

### Conditions

A

<!-- column -->

### これまでの検証（共有操作シミュレーション）

B

<!-- /columns -->`;
  for (const theme of themes) {
    const [dense, ordinary] = await render(theme, [
      `## Results\n\n${columns}\n\n![figure](data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==)\n\nSummary`,
      `## Results\n\n${columns}`,
    ], sections => sections.map(s => {
      const column = s.querySelector(".marpagent-column:last-child");
      const heading = column.querySelector("h3");
      const style = getComputedStyle(heading);
      return {
        gap: parseFloat(getComputedStyle(column).rowGap),
        size: style.fontSize,
        lines: Math.round(heading.offsetHeight / parseFloat(style.lineHeight)),
      };
    }));
    expect(dense.size, theme).toBe(ordinary.size);
    expect(dense.lines, theme).toBe(1);
    expect(dense.gap, theme).toBeLessThan(ordinary.gap);
  }
});
