# Rendered visual QA

Mechanical validation and design review answer different questions. Mechanical checks can catch overflow, overlap, unreachable assets, or text below a hard floor. They cannot establish narrative quality, scientific support, figure meaning, accessibility in context, or whether the intended observation is visible.

## Inspect the rendered sequence

Inspect the whole sequence in overview and the important pages at full size. Check:

- Reading order across neighboring pages.
- Missing or duplicated reasoning steps.
- Whether headings accurately represent their page content.
- Whether evidence and explanation appear near each other.
- Whether repeated structure helps comparison or merely repeats a template.

## Inspect individual pages

For each important page, look for:

- Text clipping, overflow, overlap, and unintended wrapping.
- Heading/body gaps, unused space, weak grouping, and unclear hierarchy.
- Figure labels, units, legends, captions, and annotations at presentation size.
- Alignment of parallel material and consistency of meaningful color or emphasis.
- Whether the audience can find the intended observation without a verbal tour.

Judge actual rendered density rather than Markdown line count. Dense material can be appropriate for reference or pre-reading; sparse material can still fail if its grouping or hierarchy is unclear.

## Verify evidence separately

Visual quality does not verify evidence. Confirm that claims match the supplied sources, conditions and uncertainty are preserved, charts have not changed scientific meaning during adaptation, and attribution remains attached. If source material is missing or uncertain, disclose that limitation rather than filling gaps.

## Use validator results correctly

Treat validator findings as measured or heuristic signals that need interpretation. Compare findings by rule and affected content after renumbering; unchanged totals can hide a regression. Do not collapse content, hide material, or shrink type merely to evade a heuristic. A clean validation run is not evidence of a good deck.

## Check delivery format

When the deck will be exported or presented away from the authoring environment, inspect the target format where feasible. Fonts, video, animation, scrolling, links, and color can differ between HTML, PDF, PowerPoint, and projection hardware. Keep required fallback outputs and disclose any format that could not be inspected.
