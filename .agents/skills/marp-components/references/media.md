# Figures, video, and Mermaid

For Vault presentations, locate an existing image with `marpx assets search "figure" --vault "/path/to/vault"` or `marpx assets list --vault "/path/to/vault"`. Embed the original using `![[Project/attachments/figure.png|800]]` without a copy or symlink. Use `marpx --vault` to render. See [Vault media reuse](../../../../docs/media-assets.md#vault-内の素材を直接参照する).

For deck-directory presentations, keep media ownership and per-file cross-deck symlinks consistent with repository AGENTS.md. Verify local paths, captions, and source attribution.

## Discover and reuse existing media

Search existing media before creating a replacement. The catalog reads
repository shared assets, deck assets, and source references without editing
them. Keep hidden slide identities separate from displayed pages. Private and
Git-ignored paths are excluded by default, including symlink targets; include
them only through an explicit local `--include-private` request.

```bash
marpx assets search "caption or filename" --repo /path/to/repo --format json
marpx assets list --repo /path/to/repo --used-by decks/talk/slide.md --preview

# List consumers before changing or deleting an owned source.
marpx assets list --repo /path/to/repo --uses decks/owner/assets/img/figure.svg

# Inspect the planned relative file link before creating it.
marpx assets reuse decks/owner/assets/img/figure.svg \
  decks/talk/assets/img/from-owner-figure.svg --repo /path/to/repo --dry-run
```

When the user has selected symlink reuse, run the same reuse command without
`--dry-run`. Preserve the selected source, use a named destination file, and
never replace an existing file or link. Report symlink/platform failures rather
than copying silently. Hash matches are candidates, not ownership decisions or
permission to deduplicate. Use `assets doctor` for broken/absolute/cyclic links,
repo escapes, directory reuse, and symlinks checked out as regular text files.
Preview output stays in the system temporary directory. See
`docs/media-assets.md` and `docs/media-reference-api.md` for the full contract.

## Choose the view from the reading task

Inspect the original image, then judge its size on the actual slide. What should a viewer be able to point to?

- **Whole view.** When comparing the composition of two pages, keep both pages complete at comparable scales. Margins, proportions, and surrounding elements are part of the evidence.
- **Detail.** When explaining how a quotation is typeset, frame the quotation with its heading and enough neighboring text to see the typographic relationship. Keep the original asset; save a derived crop alongside the consuming deck's media or frame it locally in the slide.
- **Context plus detail.** When the location matters too, show an overview with the region indicated and an enlarged view. For a chart or experimental image, retain the units, scale, legend, comparison conditions, and source needed to interpret the detail. Identify a detail view in the caption when readers could mistake it for the whole image.

For a cropped process diagram, trace the path the audience needs from its input through the transformation to its output. If an important arrow crosses the crop, show the endpoint or name it beside the detail. Match the label to the arrowhead in the original. When two slides show parts of the same system, a small marked overview can locate both details while the enlarged views carry the readable labels.

For example, a cover can show its full band and margins while a body-page detail shows a readable heading and quotation. If the point is simply that two styles can coexist, two full pages may communicate it better. Inspect the result at presentation size: can the viewer see the relevant feature, and does the crop change what the evidence appears to say?

## Figures and Media

```markdown
<figure>
<img src="assets/img/example.png" />
<figcaption>Caption text</figcaption>
</figure>
```

With width control:

```markdown
<figure style="width: 75%;">
<img src="assets/img/example.png" />
<figcaption>Caption</figcaption>
</figure>
```

Video:

```markdown
<figure>
<video src="assets/video/demo.mp4" autoplay loop muted></video>
<figcaption>Demo video</figcaption>
</figure>
```

For a PDF handout, open the exported page and check which part of the demonstration a reader can actually see. A single frame can show the setup. If readers need to see an object change position or state, choose two frames from the clip, label their times, and check that the object is identifiable in both at the final size. Describe only the change those frames support. Claims about control rate or latency need timing measurements.

### Fit media and its caption to the remaining body

Ordinary slides already have a caption-aware body. `.body.box` is a single area; `.body.col` supports a figure
beside its interpretation. A multiline heading above the body or a multiline
caption reduces the media area while keeping the text's natural height.

```markdown
## Result under the tested condition

<figure>
<img src="assets/img/result.png" alt="Describe the result" />
<figcaption>Source and conditions needed to interpret the figure</figcaption>
</figure>
```

Direct image, video, and SVG children of a figure share the remaining media
height with `contain` defaults. Multiple figures in a `.box` or column share
the column's remaining height and keep their own captions. Keep a continuous
height chain: use `.box.fill` or `.col.fill` for a nested growing area instead
of an anonymous wrapper or `height: 100%` beside a caption.

For new unequal columns, use `.col` and set `--col-width: 60%` on
only the columns needing a specific width. Unspecified columns divide the
remaining width equally, including rows with three or more columns. Equal
columns need no width declarations. Do not repeat the complementary width.
Keep existing `.col.visual` weights when preserving an intentional legacy
layout. Then adjust `--col-gap`, `--body-gap`, or `--figure-gap` on the
relevant wrapper. A whole fixed-height figure may use
`style="flex: none; height: 280px"`; its caption is included in that height.
Use `style="flex: 2"` to allocate more height to one stacked figure. The configured runtime
measures visible footers, direct footnotes and bottom logos. Set
`--body-bottom-safe` for an intentional minimum. Nested footnotes and CSS-only rendering need an
explicit reserve.

To keep an intentionally fixed inline image/video size inside the new body,
use `<figure class="figure-natural">`. Existing `.fill`-only slides keep their
current behavior without migration. Explicit inline crop (`object-fit: cover`,
`object-position`) still works in a fitting figure; preserve authored SVG
viewport settings. Do not add crop to solve overflow. If text itself cannot
fit, revise or split after rendering. The body leaves excess content visible
to diagnostics instead of shrinking text or enabling scroll.

Title, paper, and `_scroll` slides use their existing layout contracts. Full
defaults and migration examples are in `docs/theme-contract.md`.

## Mermaid Diagrams

Plain `mermaid` fences use MarpAgent's cached renderer and support `$...$` math in diagram labels. Attribute-bearing fences such as `mermaid interactive` use Core 5's renderer; diagram math and the MarpAgent cache apply only to plain fences. Choose the plain fence for printable research diagrams with formulas. Check the intended HTML and static output when using interactive diagrams.

Both renderers use the active theme's Shiki palette and the same `--mermaid-*` sizing controls below. For a needed local color change, set `--marp-mermaid-foreground`, `--marp-mermaid-line`, or `--marp-mermaid-accent` on the wrapper instead of rewriting generated SVG elements. Cached diagrams follow these CSS overrides without rerendering.

Wrap in a width-constrained div:

````markdown
<div style="width: 90%">

```mermaid
graph LR
    A[Input] --> B[Process] --> C[Output]
```

</div>
````

Use `<br/>` or `\n` inside a quoted label when a node label needs a line break:

````markdown
```mermaid
flowchart TD
    A["Long first line<br/>Short second line"] --> B[Output]
```
````

Sizing note: Mermaid is laid out before slide CSS is applied. Scoped CSS such
as `.my-flow svg text { font-size: 20px }` changes visible text only and does
not resize node boxes. To make a diagram larger, scale the SVG/container:

````markdown
<div style="width: 90%; --mermaid-width: 115%; --mermaid-max-width: none; --mermaid-overflow: visible">

```mermaid
graph LR
    A[Input] --> B[Process] --> C[Output]
```

</div>
````
