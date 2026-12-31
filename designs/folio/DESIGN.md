---
version: alpha
name: Folio
description: Editorial slides with Mincho headings, warm paper and restrained teal captions.
figures:
  d2Theme: 104
  d2Colors: {B1: "#205955", B6: "#faf7ef", N7: "#f5f2e9"}
colors:
  strong-ink: "#135858"
  primary: "#142D30"
  tertiary: "{colors.accent-strong}"
  secondary: "#475E60"
  neutral: "#F5F2E9"
  on-primary: "{colors.neutral}"
  on-surface: "{colors.primary}"
  muted-invert: "#AAAAAA"
  highlight-invert: "#FDBA74"
  surface-muted: "#E9E9DE"
  accent-strong: "#225B60"
  emphasis: "#C5D9D3"
typography:
  display:
    fontFamily: Noto Serif JP
    fontSize: 58px
    fontWeight: 600
    lineHeight: "1.20"
    letterSpacing: -0.035em
  body-md:
    fontFamily: Noto Sans JP
    fontSize: 28px
    fontWeight: 400
    lineHeight: "1.55"
  caption:
    fontFamily: Noto Sans JP
    fontSize: 22px
    fontWeight: 600
    lineHeight: "1.3"
  header-label:
    fontFamily: Noto Sans JP
    fontSize: 26px
    fontWeight: 400
    lineHeight: "1.3"
    letterSpacing: 0em
spacing:
  slide-x: 56px
  header-outdent: 16px
components:
  slide-emphasis:
    textColor: "{colors.strong-ink}"
  canvas:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-md}"
    padding: "{spacing.slide-x}"
  title:
    typography: "{typography.display}"
    textColor: "{colors.primary}"
  panel:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.secondary}"
  accent:
    textColor: "{colors.accent-strong}"
  header-band:
    typography: "{typography.header-label}"
    padding: "{spacing.header-outdent}"
  marker:
    backgroundColor: "{colors.emphasis}"
  inverted-canvas:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
  inverted-muted-text:
    textColor: "{colors.muted-invert}"
  inverted-highlight:
    textColor: "{colors.highlight-invert}"
---

# Folio Design

## Overview

Folio adapts the serif headings and paper palette of the B design study for Japanese talks with figures and tables.

## Colors

Dark ink carries the argument. Teal captions identify supporting material on warm paper.
Shared components and named color schemes have defaults that can be overridden here.
The inverted cover keeps the shared muted text and warm accent when used on
a deck with a different base theme.

## Typography

Use Mincho for the cover and page headings. Set regular page headings one
step below the cover so a longer Japanese heading leaves room for figures
and captions. Use a sans serif for body copy, table labels and captions.

## Layout

Keep the cover on warm paper with a left-aligned Mincho title. Center ordinary page headings and captions. Center the page number when the lower margin is empty and there is no context header. Use restrained teal text for table headers, with horizontal rules and aligned numeric columns.

Keep the caption close to the visible image. Give comparisons horizontal rules and align labels to the reading edge.
