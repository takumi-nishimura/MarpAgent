const test = require("node:test");
const assert = require("node:assert/strict");
const { buildReadingMap } = require("../../src/reading-map");

test("maps ordinary images and captions to visible source slides", () => {
    const source = `---
marp: true
paginate: true
header: '![logo](logo.png)'
---

<!-- _paginate: skip -->
# Read **this** 😃

![bg](background.png)

<figure><img src="a.png"><figure><img src="b.png" alt="B"><figcaption>Inner</figcaption></figure><figcaption>A &amp; B</figcaption></figure>
<img src="marked.png" role="presentation"><div aria-hidden="true"><img src="hidden.png"></div>

---

<!-- _hide: true -->
## Hidden

---

![plain](c.png)

<img src="d.png" alt="">
`;
    const [cover, last, ...rest] = buildReadingMap(source);
    assert.deepEqual(rest, []);
    assert.equal(cover.heading, "Read this 😃");
    assert.equal(cover.page, null);
    assert.equal(cover.line, 6);
    assert.equal(cover.endLine, 14);
    assert.deepEqual(cover.images, [
        { src: "a.png", alt: null, figcaption: "A & B" },
        { src: "b.png", alt: "B", figcaption: "Inner" },
    ]);
    assert.equal(last.slide, 3);
    assert.equal(last.renderedSlide, 2);
    assert.equal(last.page, 1);
    assert.equal(last.heading, null);
    assert.deepEqual(last.images, [
        { src: "c.png", alt: "plain", figcaption: null },
        { src: "d.png", alt: "", figcaption: null },
    ]);
});

for (const math of ["mathjax", "katex"]) {
    test(`preserves one TeX expression in headings and captions with ${math}`, () => {
        const [row] = buildReadingMap(
            `---\nmath: ${math}\n---\n# Read $x_i$ now\n\n<figure><img src="a.png"><figcaption>\n\nAt $t^2$\n\n</figcaption></figure>`,
        );
        assert.equal(row.heading, "Read x_i now");
        assert.equal(row.images[0].figcaption, "At t^2");
    });
}
