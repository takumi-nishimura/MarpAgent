const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");

const {
  buildOverviewDocument,
  buildReloadScript,
  buildWaitingDocument,
  extractSlides,
  getOverviewOutputPath,
} = require("../../src/overview-preview");

test("overview stops polling when it starts a reload", async () => {
  let callback;
  let cleared;
  let reloads = 0;
  let requests = 0;
  vm.runInNewContext(buildReloadScript("/meta"), {
    document: { body: { dataset: { reloadToken: "before" } }, addEventListener() {} },
    window: {
      setInterval(fn) { callback = fn; return 7; },
      clearInterval(id) { cleared = id; },
      addEventListener() {},
      location: { reload() { reloads += 1; } },
    },
    fetch: async () => { requests += 1; return { json: async () => ({ token: "after" }) }; },
  });
  await new Promise(setImmediate);
  await callback();
  assert.equal(cleared, 7);
  assert.equal(reloads, 1);
  assert.equal(requests, 1);
});

const renderedHtml = `<!doctype html>
<html>
  <head>
    <title>Example deck</title>
    <style>.bespoke-marp-parent { color: red; }</style>
    <style>div#\\:\\$p > svg > foreignObject > section { color: blue; }</style>
  </head>
  <body>
    <div id=":$p">
      <svg data-marpit-svg="" viewBox="0 0 1280 720"><foreignObject><section id="1">Title</section></foreignObject></svg>
      <svg data-marpit-svg="" viewBox="0 0 1280 720"><foreignObject><section id="2" data-marpit-pagination="1">Body</section></foreignObject></svg>
    </div>
    <script>console.log("tail");</script>
  </body>
</html>`;

test("overview output names cannot collide across decks or sessions", () => {
  const names = [
    getOverviewOutputPath("/decks/資料.md"),
    getOverviewOutputPath("/decks/発表.md"),
    getOverviewOutputPath("/decks/資料.md"),
  ];
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.match(name, /^\/decks\/\..+\.overview\.html$/);
});

test("buildOverviewDocument keeps the source slide index secondary when pagination skips the cover", () => {
  const html = buildOverviewDocument(
    renderedHtml.replace('<section id="2"', '<section id="3"'),
    { reloadToken: "token" },
  );

  assert.match(html, /__slide-number">Unnumbered<\/span>/);
  assert.match(html, /Source slide 1<\/span>/);
  assert.match(html, /__slide-number">Page 1<\/span>/);
  assert.match(html, /__page-label">Source slide 3<\/span>/);
  assert.doesNotMatch(html, /Source slide 2<\/span>/);
});

test("extractSlides returns every rendered slide svg", () => {
  assert.equal(extractSlides(renderedHtml).length, 2);
  assert.match(extractSlides(renderedHtml)[0], /<section id="1">Title<\/section>/);
});

test("extractSlides keeps the last slide even if scripts follow it", () => {
  const html = [
    '<div id=":$p">',
    '<svg data-marpit-svg="" viewBox="0 0 1280 720"><foreignObject><section id="1">A</section></foreignObject></svg>',
    '<svg data-marpit-svg="" viewBox="0 0 1280 720"><foreignObject><section id="2">B</section><script>window.x=1</script></foreignObject></svg>',
    "</div>",
    "<script>bootstrap()</script>",
  ].join("");

  const slides = extractSlides(html);

  assert.equal(slides.length, 2);
  assert.match(slides[1], /<section id="2">B<\/section>/);
  assert.doesNotMatch(slides[1], /<script>/);
});

test("buildOverviewDocument preserves slide content and labels", () => {
  const html = buildOverviewDocument(renderedHtml, {
    reloadToken: "token",
    targetSlideId: "2",
  });

  assert.match(html, /Example deck overview/);
  assert.match(html, /data-target-slide="2"/);
  assert.match(html, /Source slide 2/);
  assert.match(html, /Page 1/);
  assert.match(html, /scroll to skim the full deck/);
  assert.match(html, /marp-agent-overview__svg-root > svg/);
  assert.match(html, /\.marp-agent-overview__svg-root > svg > foreignObject > section/);
});

test("buildWaitingDocument shows a reload-ready placeholder", () => {
  const html = buildWaitingDocument("slide.md", "missing");

  assert.match(html, /Rendering overview for slide\.md/);
  assert.match(html, /data-reload-token="missing"/);
  assert.match(html, /reloads automatically/);
});

test("buildOverviewDocument includes polling live-reload script", () => {
  const html = buildOverviewDocument(renderedHtml, {
    reloadToken: "token",
    targetSlideId: undefined,
  });

  assert.match(html, /setInterval\(pollForReload, 500\)/);
  assert.match(html, /visibilitychange/);
  assert.match(html, /pageshow/);
  assert.doesNotMatch(html, /WebSocket/);
});

test("buildWaitingDocument includes polling live-reload script", () => {
  const html = buildWaitingDocument("slide.md", "missing");

  assert.match(html, /setInterval\(pollForReload, 500\)/);
  assert.match(html, /__marp_agent__\/meta/);
  assert.doesNotMatch(html, /WebSocket/);
});

test("unnumbered decks use visible positions across gaps in source slide IDs", () => {
  const source = renderedHtml.replace('id="2" data-marpit-pagination="1"', 'id="3"');
  const html = buildOverviewDocument(source, { reloadToken: "token" });
  assert.match(html, /__slide-number">Slide 2<\/span>/);
  assert.match(html, /__page-label">Source slide 3<\/span>/);
});
