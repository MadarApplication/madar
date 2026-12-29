# 11 — Design System Specification

**Status: built in UI-1 and approved by the owner on 29 December 2026.** It can be seen at `/design` on the staff site. The direction was approved on 28 December 2026 with D-29 to D-37. [19](19-ui-audit-and-direction.md) holds the audit, the reasons and the pictures. This document says what the system is, and replaces the navy and gold version of Phase 1.

## 1. Direction

**Quiet surfaces, exact numbers, visible evidence.** Madar sells certainty: checked ownership, dated proof, two signatures. The interface shows that proof everywhere, in one shape.

- A dark navy frame stays still around the work. The work itself is light, flat and dense.
- **Teal means one of two things:** what to do next, or what is chosen or proven. It never decorates.
- **Lines before boxes, boxes before shadows.** A panel has a hairline and no shadow. Shadows belong to what floats: menus, dialogs and messages.
- Reference numbers, dates and who did what are visible by default.
- **The orbit is the mark of the product** (§7). *Madar* means orbit.

## 2. Colour

Raw values live in `packages/ui/src/styles.css`, in one set for light and one for dark. Components use only the semantic names, so dark is a second set of values and never a second set of classes.

| Name | Light | Dark | Job |
|---|---|---|---|
| `frame` | `#101B2D` | `#0A1220` | Sidebar and the edge around the sheet |
| `canvas`, `surface`, `sunken` | `#F7F9FC`, `#FFFFFF`, `#F1F4F8` | `#0E1828`, `#142135`, `#1A2A42` | Page, panels, wells |
| `ink`, `muted`, `icon` | `#172033`, `#5B6B82`, `#64748B` | `#E8EDF5`, `#A3B1C6`, `#8FA0B8` | Text and icons |
| `line`, `line-strong`, `control` | `#E3E8EF`, `#CBD5E1`, `#7F8EA3` | `#22334C`, `#33476A`, `#6B7F9E` | Dividers, buttons, edges of fields |
| `accent` | `#0F8B83` | `#2FB5AA` | Marks and rings. **Never text** in light: 4.17 |
| `accent-text`, `action` | `#0C756E` | `#5FD0C5`, `#2FB5AA` | Links, what is chosen, the main button |
| `success`, `warning`, `danger`, `info`, `neutral` | each with a `-tint`, and a `-mark` except neutral | same names | Status only |
| `chart-1`, `chart-2` | `#008C83`, `#2563EB` | `#1F9D93`, `#5B8DEF` | Reserved for the first chart |

### Measured contrast

WCAG 2.2 asks for 4.5 for text and 3.0 for edges and marks. `packages/ui/test/contrast.test.ts` reads both sets from the stylesheet and fails if any pair drops below. `/design` measures the painted colours in the browser as well.

| Pair | Light | Dark |
|---|---|---|
| Main text on the page | 15.42 | 15.14 |
| Secondary text on the page / in a well | 5.14 / 4.92 | 8.19 / 6.65 |
| Link on a panel / on its tint | 5.55 / 4.80 | 8.71 / 6.54 |
| Text on the main button | 5.55 | 7.31 |
| Success, warning, danger, info, neutral on their tints | 6.40, 5.69, 5.66, 5.86, 5.63 | 7.26, 7.34, 6.94, 6.59, 5.87 |
| Secondary text on the frame / on the open section | 6.73 / 5.20 | 7.31 / 5.62 |
| Edge of a field on a panel / in a well | 3.33 / 3.02 | 3.97 / 3.55 |
| Focus ring on a panel | 5.17 | 5.01 |

**The dark set is built and tested, and staff are not offered it (D-23, D-32).** It can be seen only on the design pages.

ESLint refuses raw colours in classes.

## 3. Type

**Inter** for Latin letters and all digits, **IBM Plex Sans Arabic** for Arabic (D-30). Both are open fonts served from our own domain, at weights 400, 500 and 600. No other weight is loaded, and ESLint refuses the classes for them, because the browser would draw a false bold.

Preloaded: two Arabic weights on Arabic pages, Inter on English ones. The four files are 171 KB together, and the browser fetches only those that a page uses. The public home uses regular and semibold only, which saves it one file.

**Cost, measured** on a simulated slow phone (1.6 Mbit/s, processor four times slower), old and new version by turns, the middle of seven loads. The second round ran on the final build. The first ran just before tooltips and messages were taken off the public pages, so its script size is left out:

| | Before (Cairo) | Now |
|---|---|---|
| Public home, first text | 1.00 to 1.01 s | 1.11 to 1.23 s |
| Staff login, largest text | 0.83 to 0.85 s | 1.18 to 1.21 s |
| Movement while loading, home / login | 0.0039 / 0.0015 | 0.0020 / 0.0012 |
| Fonts, home / login | 61 / 61 KB | 127 / 168 KB |
| Scripts, home / login | 225 / 295 KB | 235 / 316 KB |

Both stay under the 2.5 s target of [14](14-testing-strategy.md). Text that could wrap differently in the fallback font has fixed line breaks on phones, because that is what moved the page.

| Style | Size / line height | Weight | Use |
|---|---|---|---|
| Hero | 32 to 56, by screen width | 600 | Public headline only |
| Display | 30 / 44 | 600 | Public section titles |
| Figure | 26 / 34 | 600 | Key amounts. 20 / 32 on a narrow phone |
| Title | 20 / 32 | 600 | Page title |
| Lead | 17 / 28 | 600 | A dialog, a public subtitle |
| Section | 15 / 24 | 600 | Panel title |
| Body | 14 / 24, and 15 on phones | 400 | Default |
| Input | 14, and 16 on phones | 400 | 16 stops iOS from zooming in |
| Caption | 13 / 20 | 400 | The smallest size |

No letter-spacing on Arabic, because it breaks joined letters. No italics, no capitals for labels.

## 4. Space, shape, depth, motion

| Group | Values |
|---|---|
| Spacing | 4, 8, 12, 16, 24, 32, 48, 64 |
| Radius | 6 controls, 8 panels, 10 sheet and dialogs, 12 top corners on phones |
| Layers | Sticky, windows, message, tooltip, in that order. A window opened over another darkens it |
| Targets | 36 px with a mouse, 44 px on phones |
| Widths | Sidebar 248, collapsed 64, side panel 360, form drawer 440, dialog 480 |
| Screens | Full layout from 1180 px. From 860 px the sidebar is icons and a record opens from the bottom. Below 860 px a phone layout |

| Motion | Time |
|---|---|
| Hover, press, tooltip, menu | 150 ms |
| Page content, dialog, message | 200 ms |
| Drawer, sheet, the ring filling | 240 ms |

One easing and no bounce. Nothing repeats except loading. With reduced motion, everything is instant. Amounts never count up, because a wrong figure must not appear even for a moment.

## 5. Two languages and two directions

- **Arabic is the default and is complete by definition.** English is for the staff workspace only (D-31). The public site and all legal text are Arabic, whatever a browser sends.
- The choice is a cookie on the staff hostname. `proxy.ts` reads it and overwrites the header that the server pages trust. Changing it loads the page again, because the title and the direction come from the server.
- Words live in catalogues: `apps/web/app/i18n` for screens and `packages/ui/src/text` for components. A missing English line fails the type check, an Arabic letter in the English catalogue fails a test, and **ESLint refuses Arabic text in any staff screen or shared component.**
- The API keeps its Arabic messages. The interface translates the stable `code`, field messages by their key, and areas and property types by their `code`. A new area without an English name shows its Arabic one.
- Only logical properties are used (`ms-`, `pe-`, `start-`), and ESLint blocks the others.
- **Mirror:** layout, panels, arrows, breadcrumbs. **Do not mirror:** clocks, check marks, the ring, the logo. Time on charts runs left to right in both languages.
- References, phones and amounts are isolated with `<bdi>`, so their order never breaks.
- **Digits are 0–9 in both languages**, as in contracts and bank transfers. Fields accept ٠–٩ and convert them.
- Dates are in Cairo time: `28 ديسمبر 2026`, `28 December 2026`.
- Interface copy is plain Egyptian Arabic and plain English.

## 6. Components

`packages/ui`. Radix gives the behaviour, and the look is ours. Screens import only from here. The package declares that it has no side effects, so a page downloads only the parts it uses. Tooltips and messages need `StaffProviders`, which the public pages and the login leave out.

| Group | Built | Rules |
|---|---|---|
| Actions | Button, icon button, action rows | One primary button in a view. Loading keeps the width and refuses a second press. An icon button always has a name, shown on hover |
| Fields | Text, list, phone, code, checkbox, checkbox group, segmented control | Label above, hint, then the error, linked to the field. Three views at most in a segmented control; otherwise tabs |
| Windows | Dialog, form drawer, bottom sheet, side panel, menu, tooltip, message | **Dialog** to decide, **drawer** to fill in, **side panel** to read. On phones a dialog and a record rise from the bottom |
| Lists | Table, toolbar, search, filter chips, sort menu, column menu, pagination | See [12](12-ui-ux-architecture.md) §8 |
| Status | Tag, notice, skeleton, empty, error, no permission, offline | An icon, a word and a colour. Never colour alone |
| Structure | Page header, panel, columns, figures, record header, next step, key and value, breadcrumbs, tabs, timeline, activity, avatar | |
| **Madar's own** | Evidence ring, strip and list, commission lines, two-person gate, disclosure panel, property card and drawings | See below |

**Focus.** Opening a window moves the focus to its title. Closing it gives the focus back to what opened it. If that is gone because the action worked, the focus goes to the title of the record it was in, and otherwise to the page title.

**Unsaved work.** A drawer that holds changes asks before it closes, and the browser asks before the page does. Saving never asks.

**Two-person gate:** a person who may not act sees a sentence with the rule and who can, instead of a button. The server is what enforces it.

**Commission lines** also show a party *without* a line, and why (BR-39). **The disclosure panel** cannot be hidden or collapsed, and has no property to do so (BR-47).

**Drawings of properties** (D-25) are for the public site only (D-36). Only collected numbers are written on them, and each is marked "رسم توضيحي".

**Added in UI-2, for the core screens:**

| Part | Rules |
|---|---|
| Board | Lanes of cards. A drag and the menu of a card run the same command, and the server decides (D-34). Without a mouse everything is in the menu. On phones one lane shows at a time. Never used for deals |
| Week strip | Seven days with what is on each. Saturday comes first |
| Request map | A ring for each stage, a quarter for each area, a dot for each open request. Late and unassigned requests have their own marks and are never the ones left out when a quarter is full. For three areas and five stages |
| Trend chart, trend line | See §10 |
| Text area | For a reason or a note |
| Table | A name can open a panel beside the list or lead to a page of its own |

A window opened from a menu gives the focus back to the button of that menu.

**Added in module 2.2:**

| Part | Rules |
|---|---|
| File row, file picker | One paper: name, state, what to do next. The rules for a file are written before anyone chooses one. An infected or locked file says why it is closed and takes a clean copy in the same place. A document is downloaded and never shown inside the page |
| Choice chip | A filter with one answer, beside the one with several |
| Table without an end | "Show older" adds rows below, for a log that has no last page |

**Built with the first module that needs it:** searchable list (2.7, for choosing a client or a property), date picker (2.8), money field (3.3), receipt ledger (3.4).

## 7. The orbit

One arc for each required proof, in order, and a dot where the record stands now. It works at 22 px in a table row and at 76 px on a record, and a written count is always beside it.

| Ring | Proofs, in order | From |
|---|---|---|
| Property, 5 | Data and photos; ownership document; first review; second review by another person; owner's consent | Spec 1.3, BR-29, BR-69, BR-70 |
| Deal, 6 | Acknowledgment; protection; viewing; contract version; first payment; independent approval | BR-13, BR-17, BR-43, BR-45, BR-11, BR-24 |

It takes the proofs themselves and not a number, because they can arrive out of order. It reports and never decides. A property can be verified at 4 of 5, because the owner's consent is a separate condition.

## 8. Status words

| Tone | Meaning | Examples |
|---|---|---|
| Neutral | Not started or closed | مسودة، ملغاة |
| Info | In progress | قيد التوثيق، متوقعة |
| Warning | Someone must act | بانتظار الاعتماد، حماية مؤقتة، إقرار معلّق |
| Success | Verified or finished | موثق، سارية، محصّلة |
| Danger | Blocked or overdue | متأخرة، محتاج قرار تسوية |

Each module adds one map from its states to a word and a tone, in the catalogues. Screens never write their own.

## 9. Interaction patterns

- **Financial confirmation:** the dialog repeats the party, the amount, the contract version and the effect. The button names the act and the amount, not "OK". The two BR-40 confirmations are never ticked in advance.
- **Ending something:** the dialog says what stops and what stays.
- **No double sending:** the button is off while it works, and an idempotency key is sent for money and commands that cannot be repeated.
- **Someone else changed it first:** the save is refused, the person is told, and one button brings the new details into the form.
- **Before the code of a page has loaded,** a login form does nothing. Otherwise the browser sends it by itself and the phone number ends up in the address. What was typed is kept.

## 10. Charts

Allowed: the request map and small trend lines beside the four weekly numbers (D-35). Everything else is a number with its comparison, or a table. Each chart has a written summary and a table view. All are plain SVG and HTML, with no library. Time runs left to right in both languages.

## 11. Review page and tests

`/design` shows the foundations, every component in every state, the patterns, Madar's own parts and links to whole screens, in both languages and both themes. Its data is invented and marked, and the page does not exist in production.

The browser suite opens each part of it in 2 languages × 2 themes × 3 widths with axe, and measures 10 widths from 360 to 1920 px for anything wider than the screen. The owner approved this page on 29 December 2026, which opened the core screens.

**The core screens** (UI-2) are at `/design/today`, `/inbox`, `/viewings`, `/properties`, `/deals` and `/home` under `/design`. They share one invented data set, and what a person does on one shows on the others until the page is loaded again. See [21](21-ui-2-report.md).

**`/design/documents`** (2.2) shows every state of a paper. Beside them is a place that uploads through the real API of the test server. There the scanner is an imitation.
