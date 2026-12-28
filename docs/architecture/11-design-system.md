# 11 — Design System Specification

Status: built in Phase 1 and waiting for the owner's review at `/design` on the staff site, with a full home page design at `/design/home`.

## 1. Direction: "the verified record"

Madar sells certainty: checked ownership, dated evidence, two signatures. The interface should feel like a well-kept **property register**, not a startup dashboard.

- **Navy carries structure**, white carries work, **gold marks one thing only: the next required action or a verified seal.** If gold appears twice in one view, one of them is wrong.
- **Hairlines before boxes.** Sections are separated by rules and spacing. A card is used only for a self-contained object such as a property.
- **Records look like records.** Reference numbers, dates, and who did what are visible by default.
- **Signature element: the evidence strip.** One component shows the chain ACK → protection → viewing → contract → payment → approval, with a date and person on each link and a clear gap where proof is missing. It appears on leads, deals and commission lines, and it is what makes the product recognisable.

From the prototype we keep: navy, white, gold and Cairo; RTL; two "doors" for industrial and commercial; mobile sheets; tables that become labelled rows on mobile. We drop: the hero gradient, pill badges everywhere, 14 px rounding on all surfaces, equal KPI tiles, and striped placeholders.

## 2. Colour

### Primitives
| Token | Value | Token | Value |
|---|---|---|---|
| `navy-900` | `#0B2343` | `gold-700` | `#7A5A0B` |
| `navy-700` | `#1B3A63` | `gold-500` | `#C9A227` |
| `navy-100` | `#E7EDF6` | `gold-300` | `#E0B84F` |
| `ink-900` | `#0E1A2B` | `gold-50` | `#FBF5E6` |
| `ink-600` | `#566173` | `green-700` / `green-50` | `#0B6B49` / `#E6F4EE` |
| `line-500` | `#7C8798` | `red-700` / `red-50` | `#A83220` / `#FBEBE8` |
| `line-200` | `#DFE4EB` | `blue-700` / `blue-50` | `#1F4E8C` / `#E8EFF8` |
| `canvas` | `#F6F7F9` | `focus` | `#1F5FBF` |
| `gold-600` | `#B8891A` | | For the ring of a proven step only, never for text |

### Measured contrast (WCAG 2.2: text 4.5, controls 3.0)
| Pair | Ratio | Use |
|---|---|---|
| Ink on canvas | 16.31 | Body text |
| Muted ink on canvas | 5.84 | Secondary text |
| Navy on white | 15.72 | Primary button |
| Navy on `gold-500` | 6.50 | Gold button text |
| `gold-700` on `gold-50` | 5.86 | Warning text |
| Green, red, blue on own tint | 5.77 / 5.78 / 7.18 | Status text |
| `line-500` on white / canvas | 3.64 / 3.39 | Input borders |
| Focus ring on white / canvas | 6.09 / 5.68 | Focus |
| `gold-300` on navy | 8.34 | Focus on navy |

**Prototype pairs that fail:** gold text `#B8891A` on its tint = **2.84**, on white = 3.17; red chip = 4.27; white on gold = 2.42. White text on gold is forbidden.

### Semantic layer
Components use only semantic names: `--surface`, `--surface-canvas`, `--text`, `--text-muted`, `--border`, `--border-control`, `--action`, `--action-next`, `--status-{success,warning,danger,info,neutral}-{fg,bg}`, `--focus`. Tailwind's theme maps to these variables. ESLint blocks raw hex values and arbitrary colours. A dark set is prepared (body text 14.54, muted 6.94) but not shipped in R1 (D-23).

## 3. Typography

**Cairo**, served from our own domain and preloaded, weights 400, 600, 700, Arabic and Latin subsets, `font-display: swap`. Preloading matters: without it the home page moved while loading (layout shift 0.21; with it 0.004).

| Style | Size / line height | Weight | Use |
|---|---|---|---|
| Hero | 32 to 56, by screen width | 700 | Home page headline only |
| Display | 32 / 44 | 700 | Public section titles |
| H1 | 24 / 36 | 700 | Page title |
| H2 | 18 / 28 | 700 | Section |
| H3 | 16 / 26 | 600 | Group |
| Body | 15 / 26 | 400 | Default |
| Table | 14 / 22 | 400 | Data |
| Caption | 13 / 20 | 400 | Metadata; the minimum size |
| Figure | 28 / 36 | 700 | Key amounts |

No letter-spacing on Arabic because it breaks joined letters. No italics. No all-caps labels. Emphasis uses weight. Input text is 16 px on mobile, which stops iOS from zooming.

## 4. Space, shape, depth, motion

| Group | Tokens |
|---|---|
| Spacing | 4, 8, 12, 16, 24, 32, 48, 64 |
| Radius | 4 for inputs, buttons and tags; 8 for panels and dialogs; full for avatars only |
| Borders | 1 px hairline; 1 px control |
| Elevation | 0 page; 1 sticky bars; 2 menus; 3 dialogs. Panels have no shadow |
| Z-index | base 0, sticky 10, drawer 30, dialog 40, toast 50, tooltip 60 |
| Breakpoints | 640, 768, 1024, 1280 |
| Motion | 120 ms feedback, 180 ms menus, 240 ms drawers; ease-out; none under reduced-motion |
| Focus | 2 px ring, 2 px offset, always visible on keyboard focus |
| Targets | 40 px desktop; 44 px mobile |

## 5. RTL and localisation

- `dir="rtl"` and `lang="ar"` on the document. Only logical properties (`ms-`, `me-`, `ps-`, `text-start`); ESLint blocks `ml-`, `left-` and similar.
- **Mirror:** back and next arrows, breadcrumbs, progress, drawers. **Do not mirror:** check marks, clocks, phones, media controls, logos.
- Mixed text: reference numbers, phones, file names and hashes are wrapped in `<bdi dir="ltr">`. Without it, `LD-2026-000101` can render in the wrong order.
- **Digits:** Latin (0–9), as in the prototype, contracts and bank transfers, with tabular figures. Inputs accept ٠–٩ and convert them.
- Currency: `625,000 ج.م`. Compact form (`2.4 مليون ج.م`) only on public cards, never in finance.
- Dates: `28 ديسمبر 2026`; dense tables `28/12/2026`; time `11:30 ص`; Cairo time zone. The week starts on Sunday.
- Arabic plurals through ICU rules (one, two, few, many).
- Interface copy is plain Egyptian Arabic. Legal text uses the lawyer's wording exactly.

## 6. Components

shadcn/ui and Radix provide behaviour. Appearance comes from our tokens, and default shadcn styling is not shipped.

| Group | Components | Specific rules |
|---|---|---|
| Actions | Button, IconButton, ActionBar | Variants: primary (navy), next (gold, max one per view), secondary, quiet, danger. Loading keeps width and blocks repeat clicks |
| Input | TextField, SelectField (the browser's own list), Select, Combobox, DatePicker, PhoneField, **MoneyField**, CodeField, FileUpload, Checkbox, Radio | Label above; hint; error text linked by `aria-describedby`. MoneyField repeats the amount in words |
| Overlay | Dialog, Drawer, Menu, Tooltip, Popover, Toast | Dialog for a decision, drawer for a record. Errors are never only a toast |
| Data | DataTable, FilterBar, Pagination, KeyValue, Tag, StatusBadge | Status is icon + word + colour, never colour alone |
| Feedback | Skeleton, EmptyState, ErrorState, PermissionState, OfflineBanner | One shared set for all eight states |
| Structure | AppShell, Sidebar, TopBar, Breadcrumbs, PageHeader, Section, Tabs, Timeline | |
| **Domain** | **EvidenceStrip**, PropertyCard, DisclosurePanel, ProtectionStatus, OwnerConsentStatus, TwoPersonGate, CommissionLineTable, ContractVersionList, ReceiptLedger, ScopeLockMap, DocumentViewer, LeadCard | Built once, used in every module |

**PropertyDrawing and StreetDrawing (proposed, D-25):** illustrations at a true scale, with a person beside the building. A property without reviewed photographs shows one instead of an empty box, always marked "رسم توضيحي". Only numbers we collect are written on it: clear height, shop or land frontage. Width, roof and windows are generic. The home page headline stands on the same drawing, from the factory to the shop, where all numbers are examples.

**Built in Phase 1:** buttons, text, phone, code, checkbox and list fields, dialog, drawer, table, status, all shared states, page structure, EvidenceStrip, PropertyCard, PropertyDrawing, DisclosurePanel, TwoPersonGate, CommissionLineTable. **The rest is built with the first module that needs it**, so that it is shaped by a real screen.

**TwoPersonGate:** when the current user may not act, the button is replaced by a sentence: "أنت مسؤول الصفقة. التأكيد لازم من شخص تاني." The server still enforces it.

**CommissionLineTable:** shows net, VAT, gross, collected and remaining, the evidence reference, and also the parties *without* a line and why (BR-39).

**DisclosurePanel:** cannot be collapsed (BR-47). It has no prop to hide it.

## 7. Status vocabulary

| Tone | Meaning | Examples |
|---|---|---|
| Neutral | Not started or closed | مسودة، ملغاة |
| Info | In progress | قيد التوثيق، متوقعة |
| Warning | Someone must act | بانتظار الاعتماد، حماية مؤقتة، إقرار معلّق |
| Success | Verified or finished | موثق، سارية، محصّلة |
| Danger | Blocked or overdue | متأخرة، محتاج قرار تسوية |

One shared map turns database states into Arabic label, tone and icon. Screens never write their own labels.

## 8. Accessibility

WCAG 2.2 AA. Full keyboard use; focus returns to the trigger after a dialog; error summary at the top of long forms; tables use real headers; live regions announce results; the code field supports paste and SMS autofill; session expiry warns before losing input. Tested with axe, keyboard scripts and NVDA in Arabic.

## 9. Interaction patterns

- **Financial confirmation:** the dialog restates party, amount, contract version and effect. The button names the act ("اعتماد 625,000 ج.م"), not "موافق".
- **Destructive action:** states what is lost, needs a reason, and focus starts on "رجوع".
- **No double submission:** button disabled + idempotency key.
- **Stale data:** a 409 shows what changed and offers a reload, and keeps typed input.
- **Forms** validate on blur, then live after the first error.

## 10. Charts

Used only where shape matters: weekly trend and funnel. Everything else is a number with its comparison or a table. Each chart has a text summary and a table view.

## 11. Showcase page

An internal `/design` route on staging shows tokens, type in Arabic and mixed text, every component in every state, the domain components, the contrast table and RTL examples. Playwright screenshots of it are the visual regression baseline. **Owner review of this page is a gate before business screens.**
