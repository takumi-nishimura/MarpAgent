const test = require("node:test");
const assert = require("node:assert/strict");
const { createConfiguredMarp } = require("../../src/slide-map");
const { extractDeckMediaReferences } = require("../../src/media-assets");

test("logo visibility uses visible slides and never leaks across renders", () => {
    const marp = createConfiguredMarp();
    const source = `---
theme: lab
logos:
  - src: a.svg
  - src: b.png
logoDisplay: all
---
<!-- _class: title -->
# Opening

---

## Body

---

## Close

---

<!-- hide: true -->
## Hidden`;
    for (const [policy, expected] of [["all", 3], ["none", 0], ["cover", 1], ["cover-close", 2]]) {
        const { html } = marp.render(source.replace("Display: all", "Display: " + policy));
        assert.equal(html.match(/class="brand-row"/g)?.length ?? 0, expected);
        assert.equal(html.match(/src="a.svg".*src="b.png"/g)?.length ?? 0, expected);
        if (policy === "cover-close") assert.match(html, /<section id="3"[^>]*data-logo-mode="images"/);
    }
    assert.doesNotMatch(marp.render("## Other").html, /class="brand-row"/);
    assert.deepEqual(extractDeckMediaReferences(source).map(x => x.reference), ["a.svg", "b.png"]);
    assert.throws(() => marp.render(source.replace("Display: all", "Display: typo")), /logoDisplay/);
});
