# Data visualization and scientific figures

## Choose the form from the comparison

| Communication need | Typical form |
|---|---|
| Compare magnitudes or ranks | Bar chart, often horizontal for rank |
| Show change over ordered trials or time | Line chart |
| Show distribution | Histogram, box plot, violin plot |
| Relate two variables | Scatter plot |
| Compare exact values or conditions | Table |
| Explain structure, causality, or procedure | Diagram rather than a statistical chart |

The form follows the reading task. Do not convert a table into a chart merely because charts look more visual.

## Preserve truthful encoding

- New bar charts normally use a zero baseline because length encodes magnitude.
- A truncated axis may be legitimate for some data and disciplines, but the range must be visible and the design must not rely on bar length alone to exaggerate the difference.
- Line charts do not always need a zero baseline, but the axis range should not hide or inflate the relevant variation.
- Preserve units, axis labels, uncertainty, sample sizes, comparison conditions, and meaningful missingness.
- Avoid 3D effects and other transformations that distort perceived magnitude.

These are evidence-integrity constraints, not a requirement to redraw every analysis figure in one house style.

## Treat analysis figures as evidence sources

A figure produced during analysis may encode scientific decisions that a slide author does not fully know. When adapting it for presentation:

- Identify the source figure and the scientific meaning that must remain unchanged.
- Do not silently alter data values, scales, uncertainty representations, included conditions, or normalization.
- Prefer readability adaptations: enlarge labels, thicken lines, separate panels, crop empty margins, improve contrast, or annotate the relevant observation.
- If redrawing is necessary, verify the redrawn encoding against the source and disclose consequential differences.
- Keep the full or original figure available when the audience may need to scrutinize it.

Do not redraw an existing analysis figure solely to satisfy a generic chart rule when doing so risks changing its scientific meaning.

## Adapt for projection

Print and analysis figures often have small labels, thin lines, dense panels, and wide aspect ratios. For projection:

- Make the intended observation visible at the expected display size.
- Split multi-panel figures when the audience must inspect panels independently.
- Remove only elements that are irrelevant to the current claim and not needed to interpret the evidence.
- Use progressive disclosure for complex figures when the explanation benefits from stages.
- Put the conclusion near the evidence; do not make the audience infer the intended comparison unaided.

## Labels, legends, and color

- Place labels close to the data when that reduces scanning, especially for a small number of series.
- Use a legend when direct labels would overlap or clutter the chart.
- Do not rely on color alone for important distinctions. Combine color with line style, marker shape, position, or text.
- Avoid red-green-only distinctions. Blue/orange is more robust for many color-vision types, but still needs redundant encoding for important series.

## Tables

Use a table when exact values, shared criteria, or conditions matter more than visual pattern. Keep header meaning clear, align comparable values, and minimize unnecessary rules and shading. Move very large tables to backup or companion material when the main task is not cell-by-cell inspection.
