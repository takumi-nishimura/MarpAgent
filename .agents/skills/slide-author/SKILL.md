---
name: slide-author
description: Create or edit MarpAgent presentations, including new decks, local revisions, restructuring, and page additions. Use slide-review for findings-only requests.
argument-hint: <deck-name-or-markdown-path> [request]
---

# Author a slide deck

Resolve the target and requested outcome from the arguments or conversation. Work in `decks/<name>/slide.md` or the supplied Markdown path. For Vault mode, use the supplied Vault root and keep that Markdown as the presentation source. New decks, revisions, and additions share this workflow; match the amount of work to the request. Findings-only requests use [slide-review](../slide-review/SKILL.md). A new single-page `paper.md` uses [paper-new](../paper-new/SKILL.md).

## Establish context and scope

Read the supplied sources, actual figures/data, relevant brief, and reference slides. Identify the audience, intended outcome, delivery format, time, and genuine constraints. Follow the user's voice and design. Use [marp-design-principles](../marp-design-principles/SKILL.md) for general audience, storyline, evidence, and visual-design judgments; apply supplied user, organization, or venue style guidance before those defaults. Ask only for missing information that materially changes the result; state consequential assumptions and flag unsupported claims. Honor a requested outline or approval stage; otherwise continue to the requested finished draft.

| Target state | Action |
| --- | --- |
| Vault presentation | Edit the chosen Markdown under the Vault root. Keep planning and source references in that file as needed. Skip the deck scaffold and companion brief/outline unless requested. |
| New deck directory | Inspect the destination, then scaffold only if it has no existing deck or template files. Write a short `brief.md` with purpose, audience, constraints, and source/asset references. |
| Existing deck directory | Read affected slides and their neighbors, then edit the current `slide.md`. A local figure change needs a local edit; a request to rethink the story can need broader changes. |
| Page addition | Resolve the new content and insertion point; choose and state a coherent position if unspecified. Insert in the same file and preserve unrelated slides. |

Scaffold a new deck directory with:

```sh
npm run marpx -- -n decks/<name>
```

Never re-scaffold or use `--force` to overwrite an existing deck as part of this workflow. Keep human-edited `slide.md` as the current presentation. An existing deck without a brief can be edited without creating one. Update the brief for changed requirements or sources, not to mirror page order or wording. Read any unique requirements in a legacy `outline.md` and preserve it; create or synchronize an outline only when requested. A target page count is a hard limit only when specified as one.

## Work in a Vault

Use [the Markdown authoring guide](../../../docs/markdown-native.md). Prefer explicit column boundaries, Markdown tables, D2 and inline Vega-Lite. Keep captions unnumbered, without automatic emphasis. Run `--lint-source` before visual validation. In Vault notes, use `<!-- class="text-xl3" -->` for the next Markdown block or `<!-- div class="col" -->` and `<!-- /div -->` around a group. Prefer existing theme classes. Reserve the optional `style` attribute for local adjustments. Raw HTML wrappers can prevent Live Preview from parsing the Markdown inside.

Follow the [Vault presentation workflow](../../../docs/usage.md#vault-presentations).
Use the existing automatic body layout with plain headings and Markdown. Keep
internal context in `> [!internal]-` blocks when it belongs in the working source.
Always pass `--vault` when rendering that source, including during validation
and delivery. Bare Marp can expose internal blocks. Keep private material and
catalog results local, and inspect the actual artifacts before release.

```sh
npm run marpx -- "/path/to/vault/Presentations/talk.md" --vault "/path/to/vault" -v --strict
```

Use `marpx assets search "figure" --vault "/path/to/vault"` or
`marpx assets list --vault "/path/to/vault"` to find a reusable image.
Reference it directly, e.g. `![[Project/attachments/figure.png|800]]`, without
copying it or creating a symlink. Verify its source and suitability for the
intended audience.

For a requested migration, read the original brief and outline and carry
their unique information into the chosen Markdown, using internal blocks
where appropriate. Retain the originals unless removal is requested.

## Develop and revise in place

For new decks or structural revisions, sketch rough headings and material in the presentation source. Decide what the audience should notice first on each page. When an important page has two plausible compositions that would lead to different readings, render both with the actual material. For example, try the whole figure and a detail when the choice affects which evidence is legible. Compare thumbnails alongside neighboring slides for reading order, then inspect the labels, units, and caption at presentation size. Keep the version that makes the claim easiest to verify.

When prose asks the audience to compare values, select one, or follow a step, try showing that relationship directly with the supplied material. Align the values being compared, or mark the selected value and place it beside the result it feeds. On the rendered slide, check whether a reader can tell what to compare or select and why. Keep the prose when it communicates the relationship more clearly.

Expand, trim, reorder, combine, or split within the same file. For a local revision or insertion, proceed directly to the affected pages and check their transitions and cross-references.

Use [marp-design-principles](../marp-design-principles/SKILL.md) for the underlying design judgment, [marp-slide-types](../marp-slide-types/SKILL.md) to choose a structure from the content and evidence, and [marp-components](../marp-components/SKILL.md) only for components being used. Preserve claims, terminology, sources, qualifications, units, comparison conditions, theme, and intentional human edits. Do not invent evidence, force equal bullet counts/cards, or change layouts merely for variety.

When placing an image, identify what the audience should be able to see on the rendered slide. Keep the whole view for layout or context, enlarge a detail for local evidence, or pair the two when its location matters. Use the [figure framing examples](../marp-components/references/media.md#choose-the-view-from-the-reading-task) when deciding between them.

For layout work, inspect default behavior, then supported theme parameters/utilities, before adding justified page-specific CSS. Record why an inline size, wrapper, or parameter is added or kept; preserve deliberate crop/scroll and emphasis. For shared layout/theme comparisons, use the [representative baselines and comparison method](../../../fixtures/layout-baselines/README.md) with matching browser and verified font conditions.

For the deck-directory workflow, follow repository media ownership: keep one-off assets with their owning deck and reuse another deck's media through named relative file symlinks. Check consumers before changing owned assets. Preserve local/inherited directives, headers, pagination, media paths, and presenter notes when inserting or moving slides. If a required cut or split changes meaning or violates a fixed constraint, resolve that concrete tradeoff from the user's priorities or ask for the missing decision.

## Inspect, correct, and deliver

Rendering, self-checking, and correction are part of authoring; they do not require a separate review task. Use [marp-validator](../marp-validator/SKILL.md) and inspect the affected renders and neighbors. For a new deck or structural change, inspect the whole sequence with `--overview` or the ordered `--images png` export. Check reasoning, evidence, figure labels, readable density, accessibility, and the requested balance of spoken explanation and standalone reading. Use the [visual QA reference](../marp-design-principles/references/visual-qa.md) to keep rendered design review distinct from mechanical validation.

If a conclusion depends on an earlier page, ask what the audience should be able to explain after seeing both. `marpx <deck.md> --reading-map` puts their headings in sequence. Use the relevant `renderedSlide` values with `--screenshot rendered:N` when you need the full-size transition. Carry forward any comparison or qualification the audience needs to make the decision.

Compare findings by rule and affected content after renumbering; unchanged totals can hide a regression. Correct introduced problems and report pre-existing ones separately. Preserve evidence when trimming or splitting, and readable body type when resizing figures. Recheck after meaningful corrections; stop repeating passed checks when no new relevant changes were made. A validator pass does not establish narrative, scientific support, or figure readability; disclose unavailable rendering rather than claiming visual success.

Replace scaffold placeholders, resolve or disclose missing source material, and remove temporary drafting comments or convert them into intentional speaker notes. Export the requested formats and summarize substantive changes, actual checks, and remaining limitations. For additions, state the insertion and resulting page-count change. Start a persistent preview only when needed or requested, and clean up task-owned previews and disposable check artifacts while retaining requested outputs and evidence.

Choose the composition from the presentation goals and constraints. In a research talk, keep the
experimental condition and caption beside the evidence; retain condition
colors across figures. For a decision meeting, give the recommendation and
the comparison that supports it prominence. For a workshop, keep the task,
time and expected output visible while people work. A single deck may need
all three approaches. Choose the cover independently of these body layouts.
