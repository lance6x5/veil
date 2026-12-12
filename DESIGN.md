<!-- Veil · © 2026 Silverlight DevTech. All rights reserved. -->
# Design

Brief: the redacted dossier. Veil reads a photo the way a records clerk reads a case file: each hidden detail is typed on a report sheet, and everything taken out of the cleaned copy gets a solid black redaction bar drawn across it. Discreet, slightly cinematic, and always clear about what is removed.

## Motif

- The page is a manila folder on a desk, with a file tab ("Case file · Photo metadata") and a lamp-lit desk behind it (a static gradient; nothing drifts).
- Sections carry typed index labels with numbers in boxes: 01 Add photos, 02 Options, 03 Your photos.
- The drop zone is a dashed intake tray; the options sit on an index card with an oxblood top rule.
- Each photo is a report sheet with a divider tab ("Exhibit 01"), a paper clip, and a typed list of fields.
- Removed values get a black redaction bar, drawn left to right, row after row. The bar re-types the value in manila, so what was removed stays readable; every row also says **Removed**, **Kept** or **Still there** in words.
- GPS location rows are a typed coordinate line with a pin icon on an oxblood-flagged strip. The summary warning is an oxblood tab that sticks out past the sheet's edge.
- A verified photo gets a small green **Cleared** rubber stamp, which lands after the last bar.

## Colors

Light theme: manila on a desk, ink-black type.

| Token | Hex | Role |
|-------|-----|------|
| `--desk` | `#C9BEA8` | Page background behind the folder |
| `--folder` | `#E6D3A3` | The manila folder and its tab |
| `--sheet` | `#FBF8F0` | Report sheets, intake tray, index card |
| `--ink` | `#1D1915` | Text, primary buttons, rules (16.5:1 on sheet, 11.8:1 on folder) |
| `--soft` | `#5B4C36` | Secondary text (7.8:1 on sheet, 5.6:1 on folder) |
| `--label` | `#3E3326` | Typed field labels (11.6:1 on sheet) |
| `--ox` | `#7A1E24` | Oxblood: warning tab, "Risky" tags, location strip edge (text on it `#F7ECD2`, 8.8:1) |
| `--bar` / `--bar-ink` | `#141210` / `#E3CF98` | Redaction bar and the value re-typed on it (12.1:1) |
| `--stamp` | `#275A3A` | "Cleared" stamp and "Verified clean" (7.6:1) |
| `--hold` | `#8A4B00` | Items that remain (6.4:1) |

Dark theme: the file room at night. Charcoal, manila type accents, the same oxblood.

| Token | Hex | Role |
|-------|-----|------|
| `--desk` | `#0C0B0A` | Page background |
| `--folder` | `#221F1A` | Folder |
| `--sheet` | `#2D2924` | Sheets |
| `--ink` | `#EDE5D3` | Text (11.5:1 on sheet, 13.1:1 on folder) |
| `--soft` | `#ABA08A` | Secondary text (5.6:1 on sheet) |
| `--label` | `#DCC489` | Manila labels, headings accents, primary buttons (8.5:1 on sheet) |
| `--ox` / `--ox-text` | `#7A1E24` / `#EE9A92` | Oxblood fills (text on them 8.8:1); oxblood text on sheet (6.7:1) |
| `--bar` / `--bar-ink` / `--bar-edge` | `#050404` / `#DCC489` / `#9E8B60` | Redaction bar with a manila edge (edge 4.3:1 against the sheet) |
| `--stamp` | `#93CBA2` | Cleared stamp (7.8:1) |
| `--hold` | `#E2A65A` | Items that remain (6.8:1) |

Color is never the only signal: risky rows carry a "Risky" tag, every row says Removed, Kept or Still there, and verdicts carry an icon and words.

## Type

- **Special Elite** (typewriter) for headings, index labels, field labels, buttons, the stamp and the coordinate line. One weight (400); no faux bold.
- **Nunito Sans** 400, 600 and 700 for body text and values.
- Both are stored in `fonts/` (see THIRD-PARTY-NOTICES.md), loaded with `font-display: swap`, and precached for offline use. Fallbacks: Courier New, then the system sans.

## Shape and icons

Square corners (2 px), double rules under the masthead and above each verdict, dashed typed-form rules between fields. Icons are small inline SVGs, 20 px, 1.75 px stroke, round caps. No emoji. Buttons and option rows are at least 48 px tall.

## Motion

- Redaction bars: 340 ms each, left to right, 60 ms apart (capped at 15 rows).
- Cleared stamp: 420 ms, lands after the last bar.
- New report sheets slide up 10 px and fade in (260 ms). Buttons, the drop tray and option rows respond in 120 to 180 ms.
- With reduced motion, all of it is skipped: bars are drawn and the stamp is down from the start.

## Accessibility

- Every control has a visible label; the file input sits inside its "Choose photos" label.
- A polite live region announces progress and results; each file is an `article` named by its file name.
- The re-typed value on a redaction bar is CSS generated content with empty alternative text, so screen readers read each value once.
- Visible 3 px focus ring (ink in light, manila in dark).
- Text contrast is at least 4.5:1 in both themes.
