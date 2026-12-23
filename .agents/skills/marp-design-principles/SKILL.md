---
name: marp-design-principles
description: Apply general slide design principles when authoring or reviewing MarpAgent decks. Covers audience and story, visual hierarchy, truthful figure adaptation, accessibility, and rendered visual QA. User-specific style, implementation mechanisms, and validator rules belong to other skills.
user-invocable: false
---

# Slide design principles

Use these principles for design judgments that are broadly useful across decks, organizations, and presentation tools. They are not a personal house style and not a replacement for the brief. Apply them in this order:

1. Explicit user requests and the deck brief.
2. User-, organization-, or venue-specific style guidance supplied with the task.
3. These general principles.

Implementation and feasibility stay separate: use [marp-slide-types](../marp-slide-types/SKILL.md) for layout mechanisms, [marp-components](../marp-components/SKILL.md) for components and media behavior, and [marp-validator](../marp-validator/SKILL.md) for mechanical rendered checks. A validator pass does not establish narrative quality, scientific support, accessibility, or figure readability.

## Read only the relevant reference

| Need | Reference |
|---|---|
| Audience, message, sequence, heading role, pacing | [Storyline](references/storyline.md) |
| Hierarchy, alignment, whitespace, emphasis, decoration | [Visual design](references/visual-design.md) |
| Chart choice, truthful encoding, scientific figure adaptation, color redundancy | [Data visualization](references/data-viz.md) |
| Contrast, type legibility, color independence, structure, motion | [Accessibility](references/accessibility.md) |
| Rendered-sequence inspection and limits of mechanical validation | [Visual QA](references/visual-qa.md) |

Do not treat these references as fixed templates. Judge the actual audience, evidence, venue, and rendered result.
