# MarpAgent Theme Contract

This document defines the engineering contract between deck authors, agent
skills, theme CSS, Tailwind build inputs, and the validator. Visual identity
tokens and rationale live in `designs/<name>/DESIGN.md`.

## Source Of Truth

Compiled theme source lives in `themes/src/`. Compiled CSS in `themes/*.css` is generated
from that source and must be regenerated with `marpx --theme` after theme source
changes. `npm test` rebuilds every theme to a temporary path and fails when the
result differs from the tracked `themes/<name>.css`.

| File | Role |
| :--- | :--- |
| `designs/README.md` | repo-level design index and default pointer |
| `designs/<name>/DESIGN.md` | visual identity, design tokens, and design rationale |
| `themes/src/_generated/<name>-design-tokens.css` | generated Tailwind v4 `@theme` tokens from `designs/<name>/DESIGN.md` |
| `themes/src/_generated/<name>-cover-tokens.css`, `<name>-body-tokens.css` | scoped choices generated from each built-in design |
| `themes/src/<name>.css` | Marp theme entry point for a design |
| `themes/src/_shared/_safelist.css` | the complete list of Tailwind-generated utilities and always-emitted Tailwind variables |
| `themes/src/_shared/_base.css` | slide canvas, title/header layout, tables, footnotes |
| `themes/src/_shared/_paper.css` | A-series paper layout components shared by the built-in themes |
| `themes/src/_shared/_layouts.css` | reusable author-facing layout components |
| `themes/src/_shared/_context-header.css` | page headings, context labels and projected body type |
| `themes/src/_shared/_body-choices.css` | projected type, palette and dark table surfaces |
| `themes/src/_shared/_code.css` | inline code, standalone listings and listings in Markdown columns |
| `themes/src/_shared/_callouts.css` | GFM alert / HTML callout classes |
| `themes/src/_shared/_typography.css` | typography utilities and emphasis |
| `.agents/skills/` | authoring patterns for agents |
| `src/deck-validator.js` | rendered readability checks and source hints |

## Design And Surface Boundary

A design is the visual identity described by `designs/<name>/DESIGN.md`.
A Marp theme entry is a CSS file that Marp can select with `theme:`.
Those are intentionally separate concepts.

The compiled themes are `lab` (default), `folio`, `muji` and `toshiba`.
All four support these canvas families.

- Widescreen slides use `size: 16:9`.
- Standard slides use `size: 4:3`.
- A-series paper uses `size: a4-portrait` or `size: a4-landscape`.
- Custom pixel canvases use `size: <width>x<height>`, such as `size: 400x200`.

Paper-specific layout lives in `themes/src/_shared/_paper.css` and is activated
by the `.paper-header` / `.paper-columns` structure. It is not a separate Marp
theme or `class:` mode. Custom pixel sizes are injected into the active theme
metadata at render time by `src/canvas-size.js`; they are not separate compiled
theme files. Future designs should add a new `designs/<name>/DESIGN.md` and
matching generated token file before remapping canvas behavior.

## Runtime packages

Swiss under `themes/packages/swiss/` is the public example. User packages
use the same loader with [separate roots](usage.md#personal-theme-packages).
The repository build and token generator operate only on compiled themes.
Never add personal examples, images or generated private CSS to public fixtures.

- `theme.css` is the entry point. Use quoted relative CSS imports and local
  SVG, PNG, JPEG or WebP URLs. Imports are resolved recursively. Local files
  must stay inside the package after symlink resolution. Images become data URLs.
- `DESIGN.md` front matter may select a compiled `base`. Its compiled CSS is
  loaded first and given the package name. Use explicit selectors for custom
  covers because selectors tied to the original theme name stay unchanged.
  Standalone packages must supply their own matching Marp theme declaration.
- `figures.d2Theme` selects a numeric D2 theme. Optional `figures.d2Colors`
  accepts six-digit hex values for B1 (outline), B6 (fill) and N7 (background).
  An authored D2 theme ID or theme override takes precedence over both defaults.
  The compiler arguments and D2 input participate in the cache key.
- Vega-Lite follows [deck plot settings](markdown-native.md#plot-settings).
  Legacy `figures.category` and `figures.font` entries have no effect.
  External images and SVGs keep their own styles.
- `example.md` selects the package by name for preview and strict validation.
  Check title, normal, divider, closing and blank slides. Paper and scrolling
  pages retain their existing layout rules.
- Use `marpx theme new <name>` for a personal package. The legacy
  `--theme-new` command below creates repository sources.

## Theme Creation Boundary

New visual identities should start from the scaffold command:

```bash
marpx --theme-new <name> --source-url <url> --no-build
```

The scaffold creates:

- `designs/<name>/DESIGN.md`, initialized from the neutral `template/theme-design.md` scaffold;
- `themes/src/<name>.css`, a Marp theme entry that imports the matching
  generated tokens, shared components, and theme-specific styles;
- `themes/src/<name>/_cover.css` and `_body.css`, for the cover and body styles;
- `fixtures/<name>-slide.md`, a smoke deck for validation.

After scaffolding, edit `DESIGN.md` first. Literal design values belong there,
not in `themes/src/<name>.css`. Compile with `marpx --theme <name>`
only after the design rationale and tokens have been adapted from the source.

Use `typography.display` for the standard cover and `typography.body-md` for reading text.
Ordinary slides share `themes/src/_shared/_slide-type.css`. Keep projection
sizes out of individual designs and `type-*` choices. Test the same Markdown with a long heading,
a captioned figure and a [code example](markdown-native.md#code-beside-an-explanation).
This makes it easier to spot a change in available height or line breaks
before adding any overrides.

### Independent slide choices

The four built-in designs export three optional, scoped classes each.
See the [authoring example](usage.md#combine-a-frame-cover-palette-and-type).

- `cover-<name>` on a `title` slide uses the named cover's colors, typography
  and composition. `cover-plain` and `cover-photo` retain the base identity.
- `type-<name>` selects the regular `##` heading and body font stacks,
  weights, tracking and leading, together with table line height
  and the reading size for code beside prose. It also applies to a centered
  contents heading. Captions, context labels and footnotes keep their
  component-specific sizing.
- `palette-<name>` selects the main surface, text, muted labels, accent,
  emphasis, links and table colors. Add `invert` to use the design's dark
  surface and light ink. Code syntax highlighting, alert semantics, diagrams
  and explicitly colored elements retain their own color rules.

Body choices require a direct `.body` child and exclude titles and paper
headers. Keep the shared body choices import after theme-specific body rules.
The frame, component geometry and spacing remain under the base theme's
control. Choosing a different type scale can still change wrapping and the
room available for a figure. Inspect a representative long heading, mixed
text and code, and table before exporting.

## Tailwind Boundary

Tailwind compiles `themes/src/*.css` into `themes/*.css`. Each theme entry
imports Tailwind with `source(none)` and registers no file globs, so no Markdown
file (deck, fixture, template, skill, or README) contributes utility
candidates. The compiled CSS depends only on tracked theme sources and is the
same in this repository and in any downstream repository that merges it,
whatever decks exist there.

The complete set of Tailwind-generated utilities is the `@source inline(...)`
safelist in `themes/src/_shared/_safelist.css`:

| Utility | Why it is safelisted |
| :------ | :------------------- |
| `grid`, `grid-cols-2`, `grid-cols-3`, `grid-cols-12` | plain equal-column or twelve-track grids |
| `col-span-3`, `col-span-4`, `col-span-5`, `col-span-6`, `col-span-7`, `col-span-8`, `col-span-9`, `col-span-12` | unequal widths within a twelve-track grid |
| `flex`, `flex-row`, `flex-col`, `flex-wrap`, `flex-1`, `shrink-0` | plain rows, stacks, and flexible sizing |
| `gap-2`, `gap-4`, `gap-6`, `gap-8`; the same sizes for `gap-x-*` and `gap-y-*` | shared spacing between items; Tailwind's quarter-rem spacing scale |
| `items-start`, `items-center`, `items-end`, `items-stretch` | alignment on the cross axis |
| `justify-start`, `justify-center`, `justify-end`, `justify-between`, `content-start` | alignment within available space |
| `min-w-0`, `min-h-0`, `w-full`, `h-full`, `max-w-full`, `max-h-full` | container sizing and intrinsic-size guards |
| `table-fixed`, `tabular-nums` | explicit HTML table layout and numeric typography |
| `text-xs`, `text-sm`, `text-xl` | adds Tailwind's paired line-height to the theme's em-based `.text-*` sizes |
| `self-start`, `self-center`, `self-end` | adds `align-self` to the theme's margin-based `.self-*` placement |

All other author-facing classes (layout components, callouts, typography,
colors, placement) are hand-written in `themes/src/_shared/` and do not depend
on Tailwind candidate detection.

Layout utilities do not choose a color, surface, border, or font size. Use them
on plain wrapper elements to compose the existing content components. Do not
mix `grid` or `flex` on a container already controlled by `.col`, `.box`, or
another layout component. Unlayered element styles (for example a figure's
width or a heading's margin) retain precedence over layered Tailwind utilities;
put sizing on a plain wrapper rather than assuming it overrides the component.
`h-full` needs a parent with a definite height; `.fill` on a body-level wrapper
is the existing way to use the remaining slide height.

Markdown `columns` supplies the grid and track ratios. Its default gap and
cell alignment live in the components layer so `gap-*` and `items-*` can
override them. A fluid captioned figure still stretches its cell to the
available row height. Markdown `column` cells support the same `place-*`
classes as boxes. See [columns and alignment](markdown-native.md#columns-and-alignment).

[`template/layouts.md`](../template/layouts.md) is the executable recipe source
for comparison tables, evidence with context, and process rows.
[`template/README.md`](../template/README.md) explains how to adapt it. Skills
reference these recipes instead of maintaining another copy of their markup.
Choose the structure from the content relationship; a recipe is not a quota
for columns, cards, or slides.

### Guaranteed CSS variables

Tailwind emits a theme variable only when a utility or theme rule uses it, so
variable availability is also made explicit. Every compiled theme defines these
variables, and deck-local styles (`style:`, `<style>`, inline `style="..."`) may
reference them:

- every design token in `designs/<name>/DESIGN.md`, such as `--color-tertiary`
  or `--spacing-md`. Each entry imports its generated token CSS with
  `theme(static)`. The paper template uses
  `--paper-accent: var(--color-tertiary)`.
- Tailwind's font-size scale `--text-xs`, `--text-sm`, `--text-base`,
  `--text-lg`, `--text-xl`, and `--text-2xl` through `--text-9xl`, with their
  `--text-*--line-height` companions. An `@theme static` block in
  `_safelist.css` declares them with Tailwind's default values, for example
  `font-size: var(--text-lg)`.
- Tailwind's `--spacing` scale, emitted by the shared gap and sizing utilities.
  It is `0.25rem`; gap values therefore scale with the rendered root text size.
- the compatibility and component variables listed under Token Boundary and in
  `.agents/skills/marp-components/references/theme-variables.md`. The
  hand-written theme CSS defines them.

Other Tailwind default theme variables, such as its color palette or font
families, are emitted only when a theme rule uses them. Deck
styles should not depend on them.

### Deck author policy

Decks may use only classes that the compiled theme defines (the components and
utilities documented in this contract and in `.agents/skills/`) and classes the
deck defines itself in a `style:` directive or `<style>` block. Other Tailwind
utilities, arbitrary values, and responsive variants are not available: there is
no per-deck Tailwind build, and serve, preview, validation, and PDF export use
the tracked compiled CSS. To make a utility available, add it to the safelist,
run `marpx --theme`, document it here, and commit the rebuilt `themes/*.css`.

`tests/unit/theme-css.test.js` checks that the compiled themes are fresh, that
no prose-derived utilities are present, that every design token and the full
text scale are defined, and that every class and every `var(--...)` used in
fixtures, example decks, templates, skills, and the README exists in every
compiled theme. The validator reports undefined or statically unknown classes
as non-blocking hints (`--hints`), including original source lines and slide/page
identity. It inventories active compiled CSS and deck-local selectors; name
presence does not establish computed applicability. See
[layout adjustments and class diagnostics](layout-adjustments.md) for the
adjustment vocabulary, override rules, diagnostic fields, and coverage limits.

Before Tailwind runs, `marpx --theme <name>` regenerates
`themes/src/_generated/<name>-design-tokens.css` from
`designs/<name>/DESIGN.md` with `@google/design.md`. In watch mode, the matching
`DESIGN.md` files are watched and the generated CSS is refreshed when the design
tokens change.

The base theme imports its own global design tokens. Every built-in and newly
scaffolded theme also imports the scoped cover and body choices. Single-theme
builds and watch mode regenerate their built-in dependencies. Rebuild all
themes before committing a change to a shared choice.

Useful commands:

- `npm run design:lint`
- `npm run design:tokens`
- `npm run design:tokens:check`
- `marpx --theme`

## Component Boundary

Agents should not require authors to paste reusable CSS into `slide.md`.
Compose plain wrappers with the supported Tailwind utilities, then add content
components as needed. Reusable components belong in the theme and are referenced
by class name from templates; a deck-specific exception may use scoped CSS.

Built-in layout primitives:

Template layout labels such as `two-column` are not theme primitives. The
`two-column` template is authored with the `.col` class below.

| Class | Purpose |
| :---- | :------ |
| `.col` | flexible row for two or more columns |
| `.centered` | bounded-width vertical grouping for short prose, agenda, or closing; combines with `.body` |
| `.fit` | shrink-to-content block with max-width guard |
| `.summary-box` | fit-to-content call-to-action or takeaway box |
| `.box` | content-placement wrapper outside `.col` |
| `.fill` | body-level layout fills remaining height above the footer safe area |
| `.body` | remaining-area composition with caption-aware media sizing, automatic on ordinary slides |
| `.figure-natural` | keep authored media dimensions inside an opted-in `.body` |
| `.place-*` | content placement inside Markdown cells, `.col > div` or `.box` |
| `.self-*` | self-placement for fit-to-content components |
| `.col.with-summary` | column layout whose per-column `.gap-box` sits at the bottom |
| `.gap-box` | per-column conclusion box inside `.col.with-summary` |
| `.feature-grid` | 2xN compact card grid |
| `.col.visual` | figure/text variant of the `.col`-based template |
| `.metric-grid` | compact numeric or KPI cards |
| `.timeline` | horizontal process or step sequence with directional arrows; `ol` adds simple numeric markers |

These components should preserve the current `lab` visual style unless a
separate visual redesign change explicitly updates it.

### Remaining body area and figures

Regular slides get one direct `.body` child automatically. The section
reserves the actual header height, the top gap, all
top-level headings and introductory text, and the bottom safe area. A heading
that wraps to another line reduces the body by that line's height. This
contract does not estimate a heading's height or change the composition at
runtime. Title, paper, and `_scroll` slides keep their existing layout systems.

Use `autoBody: false` to preserve legacy flow for an unwrapped deck.
In Lab's regular frame,
the horizontal inset is 5% capped at 64px, the context header is 52px high with
26px text. For ordinary slides with a direct H2, the context label aligns to
the body inset. The band starts 12px from the top and ends 18px above the heading.
Without a band, the top of the heading line box sits at 32px in lab, 34px in
folio, 30px in muji and 26px in toshiba. These optical corrections account for
the font and line height without changing the body bottom reserve.
Captions follow the figure's leading edge except in folio, where they are centered.
The first table column aligns to the text edge except in toshiba, which retains
an inset for its tinted cells. These rules also apply without pagination.
Title, paper, and scroll retain their existing frame geometry.

```markdown
## Result and interpretation

<div class="body col visual" style="--visual-left: 2; --visual-right: 1">
<div>
<figure>
<img src="assets/img/result.png" alt="Describe the result" />
<figcaption>Source, conditions, and qualifications</figcaption>
</figure>
</div>
<div class="place-middle">

The figure supplies the evidence. Explain its implication here.

</div>
</div>
```

`.body` is a column flex container; `.body.col` is a row whose columns stretch
to the available height. `.box` and `.col > div` keep the existing `.place-*`
controls: top/middle/bottom/spread vertically and left/center/right horizontally.
An explicit parent placement takes precedence over a `.fit` component's default
auto margins; deliberate child `.self-*` placement still takes precedence.
Use `.body.box` for an explanation or table that follows its heading.
Use a nested `.box.fill` or `.col.fill`
when another block, such as a column heading, precedes the area that must grow.
The heading-to-body gap adds `--body-heading-gap` (default `0.5em`) to the heading
margin; it does not grow when the content is short. With Lab's default type,
this leaves about 23px before prose and 28px before the first list item. Use
`.body.centered.box.place-top` for the same placement with a bounded reading
width. Placement is explicit: middle alignment can serve a focal composition or
an interpretation beside a figure, while short content alone is not a reason to
separate it from its heading. Middle placement uses `safe center`, which falls
back to the start when content is taller than its container. Overflow stays
visible for validation and does not become a reason to shrink or hide content.

Within the body and its box/column containers, prose, list, table, code, and
subheading block margins are reset so `--body-gap` provides one spacing rhythm.
Authored scoped and inline overrides retain precedence. Ordinary flow outside
the body keeps its Markdown margins.

A Markdown column row containing a code block uses a smaller reading
scale for the listing and its explanation. Long code lines wrap within
the cell, and the listing keeps its full height. Adjacent rows, a conclusion
outside the row, and rows with only inline code keep their original sizes.
Split a listing that still exceeds the available height.

An anonymous nested wrapper does not establish the height needed by a figure
or `h-full`. The height chain must run through the direct `.body`, stretching
columns, and any nested `.fill` wrappers. Avoid `h-full` beside a heading or
caption: it requests the parent's entire height before reserving those siblings.

Within that chain, each `figure` shares available height with its sibling
figures. Its direct `img`, `video`, or `svg` children share the height left after
the natural caption height and gaps. Images and videos use `object-fit: contain`;
SVG keeps its authored `viewBox` and `preserveAspectRatio`. A second caption line
reduces the media area instead of pushing the caption below the body. Stacking
media in one figure also reserves its final caption. Text keeps its font size
and natural height. Oversized text/captions remain visible to rendered clipping
and overlap diagnostics; the theme does not hide or scroll excess content.

| Variable | Default | Scope |
| :------- | :------ | :---- |
| `--body-top-gap` | `10px` | space below a header, or above the first content without one |
| `--body-heading-gap` | `0.5em` | extra separation after a heading before a direct body; independent of content height |
| `--body-bottom-safe` | `48px` | minimum reserved space above the slide bottom/padding for footnotes, footer, and pagination |
| `--body-gap` | `0.5em` | vertical gaps in the body and its column boxes |
| `--col-gap` | `1rem` | column gaps; `.col.visual` accepts its existing `--visual-gap` override |
| `--figure-gap` | `0.5em` | gaps between direct media and caption inside fitting figures |
| `--visual-left`, `--visual-right` | `1.15`, `0.85` | existing first/last column width weights |

Set ratios on the `.col.visual` wrapper and gaps on the smallest relevant
wrapper. These controls are independent of `.place-*`. For more columns use
explicit `style="flex: N"` weights on children, or the supported grid utilities
inside a `.fill` wrapper. Do not combine competing `grid`/`flex` display utilities
with `.col` or `.box` on the same element.

When constraints compete, first establish that height chain, then choose the
column ratio that gives the labels and caption enough width. Adjust the body
or figure gap if needed. To allocate more height to one stacked figure, set its
`style="flex: 2"` weight. To limit a whole media/caption group, set the figure's
`style="flex: none; height: 280px"`; a bare media `height: 100%` would leave no
caption allowance. Increase `--body-bottom-safe` for a taller footer or a larger
author-selected minimum; section- and body-local values remain supported.
If the required text itself is too tall, revise or split the slide after a
render; reducing the media cannot make that text fit.

The configured MarpAgent renderer measures direct `section > .footnote` elements
for opted-in regular bodies. It reserves space up to the highest footnote edge
plus the body's computed row gap, or `--body-bottom-safe`, whichever is larger.
Footnotes keep their absolute placement, font size, source order, and distance
from pagination. Only the available body area changes. Measurement updates after
fonts load, footnote edits/resizing, presentation scaling, and before printing.
It does not resize fixed media or change `.figure-natural`/crop opt-outs.

This measurement needs the renderer's JavaScript, including in exported HTML.
Theme CSS used alone or with JavaScript disabled retains the authored/default
`--body-bottom-safe`; measure a taller note and set that value manually. The
runtime's `--marpagent-body-bottom-reserve` is private, not an authoring control.
Native `footer`, nested notes, title, paper, and scroll layouts keep their existing
mechanisms. Multiple direct notes retain their authored positions; this reserve
does not resolve collisions between notes. Required text stays visible to
clipping/overlap diagnostics if the remaining body is too small.

The rationale and tradeoffs for measured footnote reservation are recorded in
[ADR-0013](decisions/ADR-0013-measure-direct-footnotes-when-reserving-opted-in-body-space.md),
accepted after integrated validation and the 2026-10-31 merge authorization.

Existing `.fill`-only decks retain legacy flow, bottom reserve, and natural
figure behavior. Lab's regular frame changes the inset and context hierarchy,
so existing Lab decks need rendering checks for changed line wraps. Opt in one slide at a
time by adding `.body` to its direct wrapper (for example,
`class="box fill"` becomes `class="body box"`, or `class="col visual fill"`
becomes `class="body col visual"`) and inspect the render. The new defaults
change media height allocation and reserve at least `48px`, rather than the legacy
`.fill` reserve of `1.25em`.

For intentionally fixed media inside a new body, add `.figure-natural` to
that figure. Its media keep their authored inline width/height and ordinary
flow, so the author remains responsible for fitting the group. Explicit inline
`object-fit: cover`, `object-position`, SVG viewport settings, and deliberate
crop remain authored choices. A fitting figure still honors inline crop;
`.figure-natural` is needed when the inline dimensions themselves must be fixed.
These overrides do not erase source attribution or caption qualifications.

For a wide screenshot whose caption should follow its visible image, place a
`.figure-natural` inside a `.place-middle` column. The column reserves the body
height; the image and caption form one naturally sized group inside it. A fitting
figure instead reserves a media box for the remaining height: `object-fit:
contain` can leave space inside that box, even when `--figure-gap` is small.
Check the painted image edge as well as the element's box. Natural groups still
need a rendering check when the image, caption, or column width changes.

## Token Boundary

Theme components may depend on stable compatibility variables. These variables
should map back to design tokens or derived values unless a legacy export
requires otherwise.

| Variable | Purpose |
| :------- | :------ |
| `--color-deck-gray` | shared muted gray |
| `--bg-gray-5` | subtle panel background |
| `--text-xs`, `--text-sm`, `--text-xl` | typography scale |
| `--logos-dark`, `--logos-light` | logo image lists |
| `--logo-title-background-size` | title logo background-size override |
| `--logo-header-size` | non-title header logo height |

New semantic tokens can be proposed later, but adding them should not be mixed
with a visual redesign unless that is the explicit task.

## Typography Contract

The shared engine applies BudouX phrase boundaries to every slide. CLI output
can contain several sibling SVG roots; the engine translates them under one
temporary root and removes it before returning the HTML. Phrase boundaries do
not by themselves balance line lengths; Lab captions additionally use the
balancing style described below.

The shipped themes and new theme scaffold use installed fonts. Japanese text
prefers Noto Sans JP, then Hiragino Kaku Gothic ProN, Meiryo and the generic
sans-serif family. Muji retains Helvetica Neue and Arial ahead of this list.
Folio headings prefer Noto Serif JP, then Hiragino Mincho ProN, Yu Mincho
and the generic serif family.
Deck-local styles and explicit @font-face declarations still take precedence
according to the CSS cascade. A deck can introduce its own network dependencies.
HTML recipients need matching fonts for identical line breaks. Use PDF for
fixed layout. D2 uses its [separately configured font file](d2.md).

Native Markdown quotations (`>`) use a muted left rule and a subtle surface
mixed from the current foreground/background, including inverted and named
color schemes. They have padding and retain the surrounding prose size.
The first and last child margins are removed so a quotation remains one group
inside a body layout.

Allowed author-facing text utilities:

- `.text-xl5`, `.text-xl4`, `.text-xl3`, `.text-xl2`, `.text-xl`, `.text-lg`
- `.text-sm`
- `.text-xs` for captions, dense tables, and fine print

Discouraged authoring escapes:

- `.text-xs2`
- `.text-xs3`
- `<small>`
- tiny inline `font-size` values

The theme may keep legacy render utilities for compatibility. The validator
judges the rendered size rather than these names: `text-too-small` fails text
below the readable floor wherever it comes from, including scoped `<style>`
overrides and transforms. The source heuristic `typography-drift` names the
escapes only when rendering is unavailable.

## Validation Contract

### Lab slide typography

`theme: lab` uses the typography, emphasis, caption, citation, table, and
supplementary-surface mapping in `themes/src/lab/_visual.css`, backed by
`designs/lab/DESIGN.md`. No additional class is required for normal, title, or
invert slides. The former comparison class has no selector or compatibility
alias; remove it from existing `class` and `_class` directives.

The Lab mapping excludes sections with a direct `.paper-header`. The other
themes use their own typography. Existing emphasis markup and deck-local
overrides remain valid.
Generated `--text-*`, `--leading-*`, `--font-weight-*`, and `--tracking-*` tokens
set semantic type roles; `--lab-table-header`, `--lab-table-stripe`, and
`--lab-table-border` select the table colors for the active lab surface.
`--lab-callout-color` selects the rule color from its semantic label token.
These variables belong to lab slides. The existing font-family overrides remain
`--font-body` and `--font-display`; named color schemes retain their colors.

Regular slides in lab, folio, muji and toshiba use 40px page headings,
30px body type, 1.08em subheadings, 28px tables, 22px captions and 15px footnotes.
Use `<!-- _class: normal compact -->` for a 22px table on a dense slide.
A Markdown code row uses 26px for the explanation and 22px for the listing.
Lab legacy flow uses 26px body type and 22.75px tables. Strong text in
Lab uses weight 700.
Family declarations alone do not prove that Japanese glyphs loaded.
These defaults can alter wrapping and available space even when column
order, grouping and alignment stay the same.
Validate existing lab decks after updating. See [the lab typography guide](lab-refinement.md)
for token mappings, fixed-font comparisons, known boundaries, and validation.

New lab prose uses three roles: Markdown emphasis for stress, strong for
importance, and HTML `mark` for the relevant passage being discussed.
`em` retains its lower-30% band and `strong` retains colored bold type.
`mark` paints a pale background over the central 80% of each inline fragment,
leaving 10% clear above and below, with `0.08em` horizontal padding. It inherits
the surrounding text color and clones its paint across natural line breaks.
`--lab-mark-fill` selects the light or dark design token (`--color-mark-fill`
or `--color-mark-fill-invert`); `--spacing-mark-inline` supplies the padding.
These tokens apply to lab slides. Deck-local
background, color, and padding overrides remain valid.

The `.marker` utility remains a lower-30% band for existing decks, but is no
longer recommended for new lab prose. There is no removal, automatic rewrite,
or deprecation warning. Choose emphasis or `mark` according to the intended
meaning when revising existing text. This treatment excludes paper and other
themes. See [the authoring examples](../fixtures/lab-emphasis-slide.md) and
[the adoption decision](decisions/ADR-0011-separate-lab-emphasis-from-contextual-highlighting.md).

Japanese captions already receive BudouX phrase boundaries. Lab slide
`figcaption` additionally uses `text-wrap-style: balance` to distribute short
captions across lines. The longhand preserves authored `white-space: nowrap`
and `.nobr` runs. Use `text-wrap-style: auto` on a caption to restore ordinary
wrapping. This change does not apply balancing to body text, paper, or other
themes. Line breaks still depend on the font, available width, and browser;
see [the caption comparison](evidence/ISS-0049-caption-feedback/README.md).

### Rendered checks

An opted-in `<!-- _scroll: true -->` slide keeps its original canvas size and
fixed header, first top-level heading, footer, and pagination. The plugin adds
`data-marpagent-scroll="true"` to the slide and one direct
`.marpagent-scroll-body` child. Shared scroll styles provide a focusable
vertical viewport without reducing font sizes. The scroll controller
synchronizes the current body's normalized position within the native
Bespoke presentation session, including presenter windows.

Rendered validation visits successive body positions. Vertical content beyond
the initial viewport yields a non-blocking `scroll-export-overflow` warning
because PDF/PPTX/images and printing show that viewport. Horizontal overflow
still fails as `content-clipped`. Regular slides retain their existing layout.

The validator checks rendered clipping, collisions, and readable type sizes.
Source density rules are hints, not quotas for bullet or card counts. Preserve
the information needed to understand a comparison; revise or split when the
render shows an actual readability problem, respecting fixed slide constraints.
Do not shrink body text or compress Markdown to evade a finding.

The fixture gate renders `template/layouts.md` along with the regression decks.
Browser tests measure unequal columns, gaps, and alignment in every shipped
theme; class-availability tests ensure the documented templates use emitted CSS.

## Automatic ordinary-slide bodies

Automatic body layout is the default; templates need no enabling directive.
The configured engine
wraps ordinary content in one `.body.box`, keeping only a leading heading
outside. Later headings belong to the body. A slide without a leading heading
wraps all content. Native headers/footers and style/script helpers remain outside.
Explicit direct `.body` containers take precedence. Title, paper-header, and
scroll slides are excluded; `_autoBody: false` opts out on one slide. Legacy
decks without explicit wrappers also receive automatic bodies. Set `autoBody: false`
in frontmatter to preserve their original flow. This transformation runs on parsed
tokens, shared by preview, export, and validation through the configured engine.

A page heading is the default title. Optional context headers identify a section
across multiple pages; do not copy the page title into them. [Ordered logos](usage.md#slide-logos) use a flex row with a 20px gap.
Images retain their aspect ratio at 28px in context headers, 24px at the bottom
and 48px on covers. Numbered slides reserve 82px outside the row.
The automatic body reserves space above both the row and the source text.

For legacy CSS logos on ordinary slides without headers, `.slide-logos` displays decorative logos in the bottom
safe area (24px high, right aligned); the footer uses the left part of that area.
No empty header or header-height clearance is introduced. Existing headers keep
their theme-specific logo treatment. Check unusually wide logos and long footers
when migrating an existing deck to this layout.
### 列の割合と残り幅の配分

`.col.shares` は各列の `--col-width` を0％より大きく100％以下の百分率で指定し，未指定列へ残りを均等に配分する．例えば3列の先頭だけ `--col-width: 50%` とすれば50％・25％・25％，先頭50％と中央30％なら50％・30％・20％になる．指定なしは列数に応じて均等になる．割合はgapを除いた幅に対する値である．

```html
<div class="col shares">
<div class="box" style="--col-width: 50%;">左50％</div>
<div class="box">中央25％</div>
<div class="box">右25％</div>
</div>
```

MarpAgentが描画時にgridの列配分へ変換するため，HTMLと静的出力で共通の配置を使う．plain Marpで原稿を直接描画する場合はこの変換を利用できない．直接の子要素を列として数え，入れ子の `.col.shares` は独立して扱う．幅は `60%` のような百分率リテラルで指定し，`calc()`やCSS変数参照は受け付けない．指定合計が100％を超える場合，未指定列の残りがない場合，全列指定で合計が100％でない場合は描画エラーにする．

新方式では `--visual-left`／`--visual-right` や列幅utilityを混在させず，割合だけを指定する．`.shares` のない既存の `.col`／`.col.visual` とその重み指定は維持する．以前の試作 `--visual-split` は使用しない．

旧 `--col-share: 0.6` は互換入力として受け付けるが，新規原稿では `--col-width: 60%` を使う．同じ列へ両方指定すると描画エラーになる．

### 既存原稿の重複指定を減らす手順

まず現在の原稿を描画して比較元を保存する．旧フローを比較する場合は両方で `autoBody: false` を固定し，自動bodyへの移行と指定の整理を一度に行わない．

1. `.col > div` やfigureの既定値と重複する `display`，`align-items`，`max-width`／`max-height` を1宣言ずつ外し，描画が変わらないものだけ採用する．指定名だけで不要とは判断しない．
2. 列内の `justify-content: center` は `.place-middle` で表す．既存の幅・padding・意図した寸法は比較で必要と分かったものを残す．
3. 不均等列を新方式にする場合は `.col.shares` と必要な列の `--col-width` を使う．2列なら片側，3列なら必要に応じて先頭2列だけでよい．等幅や既に簡潔な旧配置を一律に変換しない．
4. 同じ本文・画像・フォントで元の内容，見出しの増加，captionの増加を描画する．本文や図内ラベル，出典の読みやすさ，画像の表示範囲，重なりを比較する．寸法宣言だけでなく追加class・wrapperも確認する．

高さに問題が残る場合は，見出しの下の直接 `.body` から図まで，必要な入れ子に `.fill` が続いているかを先に確認する．その上で列比率，図と説明のgapを意図に合わせて調整する．同じ幅や高さの制約を親と画像へ重ねて増やさない．意図した固定寸法には `.figure-natural` を使う．内容自体が過密なら診断を残し，文字縮小やcropで隠さない．

この手順は実原稿の重複指定を整理するものであり，新方式があらゆる旧方式より少ない指定になるという保証ではない．[実原稿比較](explorations/XR-0010-compare-real-deck-layout-declarations-against-minimal-legacy-controls.md)では，多くの削減は既存CSSの活用によるものだった．
