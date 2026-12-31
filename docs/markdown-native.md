# Writing slides in Markdown

Start with [the three-slide example](../template/markdown-native.md).
Use the normal Marp heading and slide separator. Keep Markdown outside raw HTML wrappers
so Obsidian Live Preview can render headings and embeds. Tables use ordinary Markdown, with alignment
specified in the separator row. Existing HTML decks still render.

## Research results and sources

Align conditions and measurements in one table with shared units, or label
the plotted values directly. Group evidence with whitespace and alignment.
Avoid repeated tinted cards, rounded frames and badges around individual
results, including inside custom SVGs. Keep the interpretation next to the
evidence and put sources in a direct `.footnote` or footer. These retain at
least 12px of separation from the body box even with a smaller row gap.
Check the actual last line when a figure has a fixed size or a source is
positioned by hand.

## Columns and alignment

Write each control on its own top-level line. Leave a blank line between
prose and a control. These comments are consumed before Marp collects speaker
notes. Keep actual presenter notes in separate comments.

```markdown
## How the study ran

<!-- columns: 3:2 -->
<!-- align: center middle -->

![[study.png|540]]

<!-- caption -->
Setup used for both conditions

<!-- column -->

### Task

Place four pieces.

### Evaluation

Compare both trials.

<!-- /columns -->

<!-- text: center -->

The same criteria apply to both conditions.

<!-- /text -->
```

- Use `<!-- columns -->` for equal widths. Otherwise supply one positive
  integer weight per column. Use at least two nonempty columns. Multiple
  rows are allowed. Do not nest columns or cross a slide boundary.
- For a short label beside a longer explanation, use
  `<!-- columns: 1:3 class="items-center" -->`. This centers the cells
  vertically. A captioned image still uses the available row height.
  To keep the theme's spacing between several such rows and center them
  as a group, enclose the rows in `<!-- div class="box fill place-middle" -->`
  and `<!-- /div -->`.
- `<!-- align: right bottom -->` positions blocks. Choose left, center or
  right and optionally top, middle or bottom. Close with `<!-- /align -->`.
  An alignment starting a column closes automatically at its boundary.
- `<!-- text: left -->`, `center` or `right` aligns the text in a block.
  Always close with `<!-- /text -->`. Headings never split columns.
- A titled Obsidian alert such as `> [!important] Key result` keeps its
  plain-text title. Vault mode also accepts the five standard lowercase
  alert types without titles. Use `> [!internal]-` only with `--vault`.

### Code beside an explanation

Place a fenced listing and its interpretation in one Markdown row. In a
regular slide body the row uses the theme's reading size. Long lines wrap
within the column, preserving indentation and source text. A conclusion
outside the row keeps the normal slide size.

````markdown
## Record the reason for a decision

<!-- columns: 3:2 -->

```json
{
  "action": "hold",
  "reason": "Waiting for confirmation"
}
```

<!-- column -->

`action` records the choice.

`reason` explains why the system waited.

<!-- /columns -->
````

Inline code alone keeps the ordinary row layout. A standalone code block
keeps its original line breaks. Check the rendered result after editing a
listing. When it needs more height, split it at a logical boundary.

## Styling Markdown blocks

Use the [theme classes](theme-contract.md#tailwind-boundary) first. A single
comment with quoted HTML attributes styles just the next Markdown block.
For instance, the number below is large and the table keeps numeric columns
aligned. The comment does not change later paragraphs or slides.

```markdown
<!-- class="text-xl3 tabular-nums" style="text-align: center;" -->

**12.25**

<!-- class="text-xs tabular-nums" -->

| Group | Count |
| ----- | ----: |
| A     |     4 |
```

Use `=` for block attributes. Marp's `class:` and `_class:` still set slide
classes. Only `class` and `style` are supported. Quote each value once with
single or double quotes. Supply CSS declarations, not a stylesheet. In a
Vault, local CSS images follow the same path checks as other local assets.

For several blocks, open a group with `<!-- div -->` and close it with
`<!-- /div -->`. The renderer creates the wrapper after parsing Markdown.
Groups may nest. Close each inside its original column and slide.

```markdown
<!-- div class="col" style="gap: 36px;" -->
<!-- div style="flex: 0 0 45%;" -->

### Background

- Shared control
- Local updates

<!-- /div -->
<!-- div class="place-middle" -->

### Aim

Preserve prior commitments.

<!-- /div -->
<!-- /div -->
```

To adjust the gap while retaining the column ratio, use a row class such
as `gap-2`. To position just one cell, put a placement class on its
`column` marker. The first cell can use an `align` block. Keep the
generated track variable reserved for the renderer.

```markdown
<!-- columns: 2:3 class="gap-2" -->

### Setup

Measure the time for each trial.

<!-- column class="place-middle" -->

Compare the two medians.

<!-- /columns -->
```

Classes use the existing theme rules, including their parent/child
requirements. A numeric size class on a table changes its font size, not
cell padding. The validator still checks the rendered type size.

## Captions

Write `<!-- caption -->` followed by one ordinary Markdown paragraph.
Place the pair immediately below a single image, video, D2 diagram,
Vega-Lite chart or completed column group, or above a Markdown table.
Use blank lines around the media and table. Separate consecutive figures
and tables where the target would be ambiguous. Dangling and ambiguous
captions are errors. Captions have no automatic label, number or boldface.
Inline formatting remains optional. Keep alternative text separate.

```markdown
<!-- caption -->
Counts after review

| Day | Responses |
| --- | --------: |
| Mon |         8 |
| Tue |        15 |
```

## Media and charts

In a Vault, keep one local video embed per slide, on its own line, with
blank lines around it. Supply a still on the same slide for static output.

```markdown
<!-- _poster: replay-poster.jpg -->

![[replay.mp4]]

<!-- caption -->
Recorded playback at normal speed
```

Use D2 for diagrams and `vega-lite` JSON fences for inline charts.
The [example](../template/markdown-native.md) shows both. Only the Marp
renderer compiles the fences. Viewing them as diagrams in Obsidian requires
compatible plugins, such as D2 and Vega Visualizations. No plugin is needed
to read the code or the surrounding Markdown.

Charts use inline `data.values` arrays and static SVG. Do not use external
data, links, image marks, custom configuration, selection parameters or
user-defined expressions. The renderer limits each chart to 256 KiB of
input, 2 MiB of output and five seconds. For a precomputed research figure,
embed its SVG or PNG directly.

### Plot settings

[Research figures](../template/research-figures.md) pairs a theme-aware D2
diagram with a Vega-Lite chart. The same chart defaults apply across slide
themes and in Vault exports. Both front matter settings are optional.

```yaml
---
marp: true
theme: folio
plotStyle: whitegrid
plotPalette: deep
---
```

- `whitegrid` adds pale grid lines to quantitative and temporal axes.
  Choose `white` to omit them. Both use a white plot background.
- `deep` and `colorblind` provide Seaborn-compatible categorical colors.
  Set an explicit scale domain and range to preserve condition assignments
  across plots with different category orders or missing categories.
- Chart labels use Arial, Helvetica and Japanese sans-serif fallbacks.
  The type choice follows the [Nature figure guide](https://research-figure-guide.nature.com/figures/preparing-figures-our-specifications/)
  and [PLOS figure specifications](https://journals.plos.org/plosone/s/figures).
  The 20px labels and 22px axis titles are for projection. SVG scaling
  changes their displayed size. Explicit chart properties take precedence.
- The renderer supplies these defaults. Keep the existing restrictions on
  inline data and custom configuration. No Python runtime is required.

## Checks

```sh
./marpx "$note" --vault "$vault" --lint-source
./marpx "$note" --vault "$vault" -v --strict
```

The first check is opt-in. It reports layout HTML and frontmatter CSS
and parses the layout without starting a browser or compiling charts.
Run the second check to measure the rendered slides. Inspect the actual
outputs, including chart labels, caption placement and video posters.
Verify Live Preview and Reading View separately when revising a Vault note.
