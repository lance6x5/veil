<!-- Veil · © 2026 Silverlight DevTech. All rights reserved. -->
# Design

Brief: a calm, precise inspector. Veil reads a photo the way a careful clerk reads a form: line by line, in plain words, flagging only what matters. Nothing flashes; the one strong signal is red for things that can identify you.

## Colors

| Token        | Hex       | Role |
|--------------|-----------|------|
| `--ink`      | `#14181F` | Text; the rule above each "after cleaning" block |
| `--paper`    | `#F4F5F2` | Page background, a cool matte white |
| `--card`     | `#FFFFFF` | Drop zone and file cards |
| `--graphite` | `#545D69` | Secondary text, tick bullets, hairlines (5.9:1 on paper) |
| `--register` | `#00739F` | The one accent: primary buttons (white text 5.2:1), focus ring |
| `--pass`     | `#1E6B3A` | "Verified clean", always with a ✓ |
| `--hold`     | `#9A5200` | Items that remain, always with a "!" |
| `--stop`     | `#B3261E` | Risky items and errors, always with the word "Risky" or a "×" |

Color is never the only signal: risky rows carry a "Risky" tag, verdicts carry ✓, ! or ×.

## Type

System UI stack for text and buttons; system mono stack with tabular figures for sizes and format labels. No webfonts, so nothing is fetched.

## Shape

Square corners (2 px), 1 px hairline rules, ruler-tick bullets on finding rows. Buttons and checkbox rows are at least 48 px tall. The layout is a single column up to 820 px wide; on phones the finding rows wrap the value under the label and buttons go full width.

## Accessibility

- Every control has a visible label; the file input sits inside its "Choose photos" label.
- A polite live region announces progress and results; each file is an `article` named by its file name.
- Visible 3 px focus ring in the accent color.
- Text contrast is at least 4.5:1 everywhere.
