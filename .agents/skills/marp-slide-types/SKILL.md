---
name: marp-slide-types
description: Choose and author MarpAgent slide.md layouts from the content, evidence, and audience. Covers lab/shared-theme structures and variants; paper.md uses marp-paper.
user-invocable: false
---

# Slide layouts

Use [marp-design-principles](../marp-design-principles/SKILL.md) for the underlying audience, storyline, evidence, and visual-design judgment. This skill turns that judgment into concrete MarpAgent structures. Decide what the audience needs to understand on this page and which material supports it, then choose the visual structure and read only its example. Separate composition (reading order, proportions, alignment) from visual identity (colors, fonts, surfaces). Preserve the user's design and active theme; these patterns use shared components, so verify support before applying them to another theme.

## Content before layout

- Give each page a clear role in the argument. Use a specific, supported heading when it helps; a section title, question, or demonstration may be more appropriate than a conclusion. Do not turn a tentative observation into a certain claim just to make the heading punchier.
- Inspect real figures, data, examples, and screenshots before fitting text around them. Make the relevant observation visible with framing, labels, or annotation. Keep units, conditions, uncertainty, and source attribution needed to interpret it; do not substitute a decorative illustration for evidence.
- Match the user's terminology, voice, and reference decks. Write concrete sentences and remove redundant headings or repeated takeaways. Spoken presentations and reading decks need different amounts of context.
- Let relationships determine form: a comparable set may need a table, a process a sequence, a result a figure, and a decision a short statement. Bullets, columns, cards, and callouts are useful when that relationship calls for them. Do not force three points, equal text lengths, a summary box on every page, or a prescribed mix of layouts.
- Preserve visual consistency while allowing content to take different amounts of space. Do not change a useful repeated structure merely to increase variety. Judge the rendered page and its neighbors, not a template quota.

## Layout references

| Content | Template label | Reference |
|---|---|---|
| Shared comparison criteria, evidence with context, or process rows | Table / plain Tailwind composition | [Composition recipes](references/composition.md) |
| Opening cover | `title` | [Basic layouts](references/basic-layouts.md) |
| Explanation, agenda, recap, closing | `content` with the appropriate variant | [Basic layouts](references/basic-layouts.md) |
| Independent parallel content | Columns using `.col` | [Basic layouts](references/basic-layouts.md) |
| Several peer columns or cards | `two-column` + `multi-column` / `feature-grid` | [Advanced layouts](references/advanced-layouts.md) |
| Media and interpretation | `two-column` + `visual` | [Advanced layouts](references/advanced-layouts.md) |
| Metrics or chronology | `content` + `metric-grid` / `timeline` | [Advanced layouts](references/advanced-layouts.md) |
| Alignment and placement | Existing theme utilities | [Placement](references/placement.md) |

The labels describe examples, not a fixed taxonomy every page must fit. `two-column` uses `.col`; `content (summary variant)` remains a content slide. The title layout is intended for an opening cover; a recap usually needs a normal content slide.

For business explanation decks, begin with the table or plain composition recipes when readers need to compare details. Preserve shared criteria, units, conditions, and necessary context. A wider evidence column and a short interpretation often work better than equal cards; use a card surface only when it helps group or distinguish content. The recipes are rendered in CI and are the canonical markup to copy and adapt.

Choose a denser composition when the content relationship and readable result justify it, even if the user has not named its CSS class; preserve an explicitly fixed layout. Compose with supported utilities and components before adding scoped CSS for a genuine local need. Respect slide count and content constraints when deciding to split.

Evaluate rendered information density, not just Markdown line counts. Do not collapse source lines, hide content in excluded blocks, or shrink body text to evade a heuristic. See [marp-validator](../marp-validator/SKILL.md) when an actual finding needs interpretation.

## Use the slide's body area

Ordinary slides use automatic body layout by default. Write the page heading and plain Markdown;
the renderer supplies `.body.box`. Context headers are optional and should span
several pages rather than repeat the page title. For columns or custom placement,
keep the heading outside one explicit direct `.body` wrapper. Use `autoBody: false` in frontmatter to preserve legacy flow; `_autoBody: false` disables it on one slide. Start with the canonical [composition recipes](references/composition.md).
Choose a reading width and placement for the material. Start explanations and
tables with `.body.box` so they follow the heading at a stable gap, even when
short. `.body.centered.box.place-top` also bounds the reading width.
`.body.col.visual` gives a figure and interpretation a shared height. Use middle
placement for a deliberate focal composition or alignment to a figure, rather
than because the body is short. Keep comparison headings aligned and preserve
deliberate layouts in existing decks.

Inspect the whole canvas as well as text fit. Do not enlarge the heading/body
gap to distribute short content across the canvas. Unused space after a complete
group can remain. Reconsider width, grouping, and placement when labels compete,
lines become hard to follow, or the main figure is too small to read. These observations are
review prompts, not automatic failures or a requirement to center every page.
Use supported body/placement primitives before adding page-specific coordinates
or empty spacing elements. A validator pass does not establish visual balance.
