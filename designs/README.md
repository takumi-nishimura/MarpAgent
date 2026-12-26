# MarpAgent Designs

Available designs:

| Design | Source | Generated tokens | Theme |
| :----- | :----- | :--------------- | :---- |
| `folio` | `designs/folio/DESIGN.md` | `themes/src/_generated/folio-design-tokens.css` | `theme: folio` |
| `lab` | `designs/lab/DESIGN.md` | `themes/src/_generated/lab-design-tokens.css` | `theme: lab` |
| `muji` | `designs/muji/DESIGN.md` | `themes/src/_generated/muji-design-tokens.css` | `theme: muji` |
| `toshiba` | `designs/toshiba/DESIGN.md` | `themes/src/_generated/toshiba-design-tokens.css` | `theme: toshiba` |

Folio pairs Mincho page headings with sans-serif prose, warm paper, and teal figure captions. Select `theme: folio` to use it with ordinary Markdown. See the [table and figure fixture](../fixtures/folio-slide.md).

## Automatic contents gallery

The first two slides of the [sample manuscript](contents/slide.md) use the same heading and generated entries. The default places them at the top left. Add `<!-- _class: toc-center -->` to an automatic contents slide to center its heading and list together in the available body area. The heading is centered and each numbered entry is left-aligned. The context header and footer keep their usual positions.

[![Default and centered contents in the lab theme](contents/placement.png)](contents/placement.png)

Use `npm run marpx -- designs/contents/slide.md --overview` to compare both layouts. The four content pages produce three entries because the first two share a header.

## Creating a design

Create another design with:

```bash
marpx --theme-new <name> --source-url <url> --no-build
```

Then replace the scaffolded `designs/<name>/DESIGN.md` notes with the extracted
design rationale and token values before compiling the theme.

Designs and surfaces are separate concepts:

- A **design** owns visual identity, tokens, and rationale.
- A **canvas family** owns output form and aspect ratio, such as `16:9`, `4:3`,
  A-series paper, or custom pixels.

Paper layout components are shared by the `folio`, `lab`, `muji`, and `toshiba` design
implementations, not exposed as a separate design system or Marp theme.

### Cover and body styles

Use `theme:` for the deck identity and `<!-- _class: title -->` for its
standard cover. A cover can opt into a shared layout while the deck uses
the selected theme's typography and colors.

| Cover class | Layout |
| :--- | :--- |
| `title cover-plain` | Left-aligned title without the standard cover decoration. |
| `title cover-photo` | Title and author information on the left, full-height photo on the right. |
| `title cover-lab` | Lab standard cover with a centered title and a horizontal rule. |
| `title cover-folio` | Folio standard cover with a left-aligned Mincho title on warm paper. |
| `title cover-muji` | MUJI standard cover with a kinari band and right-aligned event information above the title. |
| `title cover-toshiba` | Toshiba standard cover with diagonal stripes and a red vertical title rule. |

Each named cover uses its own typography, colors, and layout. Pick one
cover class on the title slide. The `theme:` directive sets the body style
for the deck. For example, a Lab deck can open with the MUJI cover.

```markdown
---
marp: true
theme: lab
---

<!-- _class: title cover-muji -->
<!-- _header: Robotics Seminar · 2026.11.20 -->

# Research title

<div class="author">

Presenter name

Robotics Laboratory

</div>

---

## Body heading

The body uses the Lab theme.
```

To keep the Lab frame but choose the typography and colors separately,
set `class: normal type-folio palette-muji` in the frontmatter. Pick one
type and one palette from `lab`, `folio`, `muji` or `toshiba`.
See [combining theme choices](../docs/usage.md#combine-a-frame-cover-palette-and-type).

Use an H1 for the title, an optional paragraph before it for the event name,
and a paragraph or `.author` block below it for the presenter and affiliation.
For `cover-photo`, add a standalone image anywhere on the cover. A portrait
image with the subject near the center works well with the panel's crop.

```html
<img class="cover-image" src="assets/img/demo.jpg" alt="Describe the demo">
```

Set `object-position` on the image to adjust the crop when needed.

New themes have independent `_cover.css` and `_body.css` files alongside
their entry stylesheet. Shared layout rules provide columns, figures and paper
canvases. Put identity tokens in DESIGN.md and keep cover-only placement in
the cover stylesheet. New themes start with a neutral design.

## Cover and body gallery

| Theme | Standard cover · `title` | Plain cover · `title cover-plain` | Photo cover · `title cover-photo` | Body |
| :--- | :--- | :--- | :--- | :--- |
| `lab` | [![Lab standard cover](previews/lab-title.png)](previews/lab-title.png) | [![Lab plain cover](previews/lab-cover-plain.png)](previews/lab-cover-plain.png) | [![Lab photo cover](previews/lab-cover-photo.jpg)](previews/lab-cover-photo.jpg) | [![Lab body slide](previews/lab-body.png)](previews/lab-body.png) |
| `muji` | [![MUJI standard cover](previews/muji-title.png)](previews/muji-title.png) | [![MUJI plain cover](previews/muji-cover-plain.png)](previews/muji-cover-plain.png) | [![MUJI photo cover](previews/muji-cover-photo.jpg)](previews/muji-cover-photo.jpg) | [![MUJI body slide](previews/muji-body.png)](previews/muji-body.png) |
| `toshiba` | [![Toshiba standard cover](previews/toshiba-title.png)](previews/toshiba-title.png) | [![Toshiba plain cover](previews/toshiba-cover-plain.png)](previews/toshiba-cover-plain.png) | [![Toshiba photo cover](previews/toshiba-cover-photo.jpg)](previews/toshiba-cover-photo.jpg) | [![Toshiba body slide](previews/toshiba-body.png)](previews/toshiba-body.png) |

Open a thumbnail for the 1280 × 720 render. The
[shared manuscript](previews/slide.md) shows the standard, plain, and photo
covers followed by a body slide. The standard and photo covers set the same
Japanese research title. The photo is a generated illustration for comparison.

To try the example, run `npm run marpx -- designs/previews/slide.md --overview`
from the repository root. For the other rows, set the manuscript's frontmatter
to `theme: muji` or `theme: toshiba`. Export with
`npm run marpx -- designs/previews/slide.md --images png --output out/cover-body.png`.
The saved previews use Chromium at 1280 × 720 with Noto Sans JP available.

On regular body slides, lab and toshiba use 44 px page headings, 32 px body text and 28 px tables. MUJI uses 40, 30 and 27 px respectively. A context header directly followed by a page heading leaves a 24 px gap in all three designs.
