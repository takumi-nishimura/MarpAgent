# Writing slides in Markdown

Start with [the three-slide example](../template/markdown-native.md).
Use the normal Marp heading and slide separator. Keep layout HTML and CSS
out of new Vault manuscripts. Tables use ordinary Markdown, with alignment
specified in the separator row. Existing HTML decks still render.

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
- `<!-- align: right bottom -->` positions blocks. Choose left, center or
  right and optionally top, middle or bottom. Close with `<!-- /align -->`.
  An alignment starting a column closes automatically at its boundary.
- `<!-- text: left -->`, `center` or `right` aligns the text in a block.
  Always close with `<!-- /text -->`. Headings never split columns.
- A titled Obsidian alert such as `> [!important] Key result` keeps its
  plain-text title. Vault mode also accepts the five standard lowercase
  alert types without titles. Use `> [!internal]-` only with `--vault`.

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
