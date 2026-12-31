const { test, expect } = require("@playwright/test");
const { createConfiguredMarp } = require("../../src/slide-map");
const fs = require("node:fs");

test("mixed-width logos clear pagination, headings and long sources", async ({ page }) => {
    test.setTimeout(120000);
    const marp = createConfiguredMarp();
    await page.route("https://example.test/**", route => {
        const width = parseInt(new URL(route.request().url()).pathname.slice(1), 10);
        return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="24"><rect width="100%" height="100%"/></svg>' });
    });
    const images = [36,79,174].map(w => "  - src: https://example.test/" + w + ".svg").join("\n");
    for (const theme of ["lab", "folio", "muji", "toshiba"]) {
        marp.themeSet.add(fs.readFileSync("themes/" + theme + ".css", "utf8"));
        const { html, css } = marp.render(`---
theme: ${theme}
paginate: true
logos:
${images}
---
## Heading

Evidence.

<!-- class="footnote" -->

${"Source information. ".repeat(15)}

---

<!-- _header: Appendix -->

## Comparison

Evidence.

---

<!-- _paginate: skip -->

## Unnumbered

Evidence.

---

<!-- _class: title -->
<!-- _paginate: skip -->
<!-- _footer: ${"Source information. ".repeat(10)} -->

# Cover with footer

---

<!-- _class: title -->

# Cover with footnote

<!-- class="footnote" -->

${"Source information. ".repeat(15)}

---

## Ordinary footer

<!-- _footer: Source information -->

Evidence.`);
        await page.setContent(`<style>body{margin:0}${css}</style>${html}`);
        const sizes = await page.locator("section").evaluateAll(ss => ss.map(s => {
            const row = s.querySelector(".brand-row");
            const images = [...row.children].map(im => im.getBoundingClientRect());
            const box = s.getBoundingClientRect();
            const after = getComputedStyle(s, "::after");
            const note = s.querySelector(".footnote, footer");
            return {
                height: images[0].height,
                widths: images.map(r => r.width),
                gaps: images.slice(1).map((r,i) => r.left - images[i].right),
                right: box.right - images.at(-1).right,
                clearance: box.right - images.at(-1).right - parseFloat(after.right) - parseFloat(after.width),
                noteGap: note ? images[0].top - note.getBoundingClientRect().bottom : null,
                header: !!row.closest("header"),
            };
        }));
        expect(sizes[0].widths, theme).toEqual([36,79,174]);
        expect(sizes[1].header, theme).toBe(true);
        for (const s of sizes.slice(0,2)) {
            expect(s.gaps, theme).toEqual([20,20]);
            expect(s.clearance, theme + JSON.stringify(sizes)).toBeGreaterThan(12);
        }
        expect(sizes[0].right - sizes[2].right, theme).toBeCloseTo(82, 0);
        for (const index of [0, 3, 4, 5]) {
            expect(sizes[index].height, theme).toBe(index === 3 || index === 4 ? 48 : 24);
            expect(sizes[index].noteGap, theme + " slide " + (index + 1)).toBeCloseTo(12, 1);
        }
    }
});
