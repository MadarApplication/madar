# 19 — UI Audit and Design Direction (UI-0)

**Status: approved by the owner on 28 December 2026, with every recommendation in §1.** UI-1 was authorised the same day, on the development machine only. This document replaces the visual parts of [11](11-design-system.md) and updates [12](12-ui-ux-architecture.md); both were rewritten at the end of UI-1. The findings and plans below are kept as they were approved.

Source: the owner's brief of 28 December 2026, "Premium Enterprise SaaS UI/UX & Design System Implementation". The design stages are called **UI-0 to UI-5** here, so they are not confused with the engineering phases in [16](16-roadmap.md).

**See it:** open [ui-direction/preview.html](ui-direction/preview.html) in a browser. It is one file and needs no server or internet. It switches between Arabic and English, and between light and dark. All its names and numbers are invented.

| Screen | Picture |
|---|---|
| Home | [home.png](ui-direction/home.png), [English, dark](ui-direction/home-english-dark.png), [phone](ui-direction/phone-home.png) |
| Properties | [properties.png](ui-direction/properties.png), [phone](ui-direction/phone-property.png) |
| Inbox | [inbox.png](ui-direction/inbox.png) |
| Deal | [deal.png](ui-direction/deal.png) |
| Staff | [staff.png](ui-direction/staff.png) |
| Foundations | [foundations.png](ui-direction/foundations.png) |

## 1. Decisions, all approved as recommended

| ID | Question | Recommendation |
|---|---|---|
| **D-29** | The new palette replaces the approved navy and gold everywhere, **including the public home page approved in D-25**. Accept? | Yes. Your colours are kept exactly. Where one fails the contrast your brief asks for, a darker companion carries the text (§4.1). Gold is retired. |
| **D-30** | Inter and IBM Plex Sans Arabic replace Cairo. Accept the extra download? | Yes, with three Arabic weights. About 170 KB of fonts instead of 62 KB, served from our own domain, with only the two needed first preloaded. |
| **D-31** | English. I found no mention of an English interface in the specification or the appendix, so this adds scope. How far does it go? | Staff workspace only for now, with Arabic as the default. The public site and all legal text stay Arabic until the lawyer approves a translation. |
| **D-32** | Dark mode. D-23 says not in R1, and your brief makes it depend on scope. | Keep D-23: build and test the dark tokens in UI-1, but do not show the switch to staff yet. |
| **D-33** | Most screens in the brief have no backend yet (§6). What is built first? | Design system and shell, then the core screens as marked demos under `/design` for your review. Each real screen is connected when its module is built. |
| **D-34** | Dragging cards between stages. Stages have rules, so a free drag would break them. | Requests: a drop opens the same command as the menu, and the server decides. Deals: never draggable. |
| **D-35** | The brief asks for more charts than document 11 allows (weekly trend and funnel only). | Allow the request map (§3), which replaces the funnel, and small trend lines beside the four weekly numbers. No donut: the brief's distribution figures compare better as numbers. |
| **D-36** | The approved property illustrations. | Keep them on the public site, where a property has no photographs. Remove them from staff work screens. |
| **D-37** | Two R1 items have an endpoint but **no module in the roadmap builds them**: notifications, and the audit log screen (§6). | Audit log screen in module 2.2, since its data already exists. Notifications in 2.4, the first module where work passes between people. |

## 2. Audit of the current interface

"Committed" is what is on GitHub (module 2.1). "Unfinished" is the first redesign attempt, which exists only on the development machine, uncommitted. It was written before this brief and is frozen.

### Screens

| Route | State | Verdict |
|---|---|---|
| Public `/`, `/login`, `/legal/{kind}`, 404 | Committed | Structure stays. Colour and type change |
| Staff `/login` | Committed | Structure stays |
| Staff `/` | Committed | Only a welcome and a list of coming sections. To be redesigned |
| Staff `/staff` | Committed, redone in the unfinished work | The flows of the unfinished work stay, its look goes |
| `/design`, `/design/home` | Committed, internal | Become the review pages of the new system |

### Findings

| # | Severity | Finding | Fix in |
|---|---|---|---|
| 1 | High | **Focus is lost when a drawer closes.** A drawer opened from code has no trigger, and the library then cancels the browser's own return of focus. A keyboard user lands at the top of the page. Seen in a failing test on the unfinished work. The committed staff page opens its drawers the same way, so it should be affected too; that was read in the library source and not run. | UI-1 |
| 2 | High | The shell has no search, notifications, breadcrumbs or collapsing, although document 12 already requires the first three. | UI-1; search and notifications work only once their endpoints exist |
| 3 | High | Tables cannot sort, filter, page or hide columns. Every module after 2.1 needs this. | UI-1 |
| 4 | Medium | Moving between staff pages reloads the whole page. | UI-1 (already solved in the unfinished work) |
| 5 | Medium | No menu, tabs, pagination, tooltip, toast, date picker, timeline or searchable list exists as a component. | UI-1, or the module that first needs it |
| 6 | Medium | 433 lines of Arabic text sit inside 36 source files. English is impossible without moving them. | UI-1 |
| 7 | Medium | The interface has no recognisable mark on work screens. Navy, white and gold panels look like many other dashboards. | §3 |
| 8 | Low | The unfinished work has swinging and 700 ms effects. The brief asks for 150–250 ms and no bouncing. | Dropped |

### What is good and stays

Right-to-left layout with logical properties; status as icon, word and colour; the evidence strip; the reason shown when a person may not act; the party without a commission line shown with its reason; real loading, empty, error and offline states; accessibility tests in the browser suite.

### The unfinished work

| Keep | Drop |
|---|---|
| Return of a deactivated person and change of number (D-27): database, API and tests | Gold, Cairo, large drawings on work screens |
| One record with focused steps for edit, number and return | Swinging badge, moving truck |
| Area coverage, toast, tooltip, navigation without reloading | Haze and patterned backgrounds |

Its last browser run passed 11 of 14. One of the three failures looks like a test mistake: it reads the table while a dialog hides it from assistive tools. The other two are finding 1, on desktop and on phone. Nothing has been changed since. D-27 has not been run against a real Supabase.

## 3. Direction

**Quiet surfaces, exact numbers, visible evidence.** The product's value is that every property and every pound has proof behind it. The interface shows that proof everywhere, in one shape.

**The orbit.** *Madar* means orbit, and it becomes the mark of the product.

- **Evidence ring.** One arc for each required proof, and a dot where the record stands now. The same ring works at 22 px in a table row and at 76 px on a deal. A written count is always beside it, so it is never colour or shape alone. Its proofs are listed below.
- **Request map.** Rings are stages, dots are open requests, sectors are areas. The nearer the centre, the nearer a deal. Dots stand at equal distances, so a longer run means more requests, and overdue ones come first. It has a table view. One area holds about 20 dots on the outer ring; above that it shows counts instead. With more than three areas the sectors get narrower, so it has to be tested again before a fourth area opens.

| Ring | Proofs, in order | From |
|---|---|---|
| Property, 5 | Data and photos; ownership document; first review; second review by another person; owner's consent | Spec 1.3, BR-29, BR-69, BR-70 |
| Deal, 6 | Acknowledgment; protection; viewing; contract version; first payment; independent approval | BR-13, BR-17, BR-43, BR-45, BR-11, BR-24 |

The lists are my proposal. The rules require these proofs but do not call them a score. The ring never opens or blocks anything: the server's rules do. A property can be verified at 4 of 5, because the owner's consent is a separate condition.

| Principle | In practice |
|---|---|
| The frame is navy, the work is light | One navy frame holds the navigation. The work area is a single sheet set into it |
| One teal button per view | It is always the next valid step. Everything else is neutral |
| Work before statistics | Home opens with what is waiting for this person. Figures come after |
| Lists lead to records | A row opens a side panel. The list stays in place |
| Rules are visible | A blocked action says which rule blocks it and who can act |
| Dense, not crowded | 14 px text, 52 px rows, hairlines, few boxes |

The drawn logo is still expected from the owner. The small orbit beside the name in the preview is a placeholder.

## 4. Tokens

### 4.1 Colour

Measured with the WCAG formula. Text needs 4.5, control borders and marks need 3.0.

| Your colour | On white | Problem | Used for | Companion | Its contrast |
|---|---|---|---|---|---|
| Teal `#0F8B83` | 4.17 | Fails as text and under white button text | Rings, marks, selected icons | `#0C756E` for buttons, links and text | 5.55 on white, 4.80 on its tint |
| Slate `#64748B` | 4.76 | 4.31 on `#F1F4F8` | Icons | `#5B6B82` for secondary text | 5.43 white, 5.14 page, 4.92 subtle |
| Muted `#94A3B8` | 2.56 | Fails as text on every light surface | Text on navy only (6.73) | `#5B6B82` | as above |
| Success `#16A34A` | 3.30 | Fails as text | Marks | `#166534` on `#E8F6ED` | 6.40 |
| Warning `#D97706` | 3.19 | Fails as text | Marks | `#9A4A08` on `#FDF3E3` | 5.69 |
| Danger `#DC2626` | 4.83 | 4.38 on `#F1F4F8` | Marks | `#B91C1C` on `#FDECEC` | 5.66 |
| Info `#2563EB` | 5.17 | None | Marks, focus ring | `#1D4ED8` on `#E9F0FE` | 5.86 |

Used as given: `#101B2D` frame, `#17263B` frame hover, `#DDF3F0` selection, `#F7F9FC` page, `#FFFFFF` surface, `#F1F4F8` subtle, `#172033` text (16.27).
Added: input border `#7F8EA3` (3.33), hairline `#E3E8EF`, strong line `#CBD5E1` (decoration only).

**Dark set, prepared and not shown (D-32):** page `#0E1828`, surface `#142135`, raised `#1A2A42`, text `#E8EDF5` (13.75), secondary `#A3B1C6` (7.44), teal text `#5FD0C5` (8.71), button `#2FB5AA` with dark text (7.31), input border `#6B7F9E` (3.97).

**Charts:** `#008C83` and `#2563EB` in light, `#1F9D93` and `#5B8DEF` in dark. Both pairs pass the check for colour-blind readers. Your teal is 0.003 below the minimum strength for a chart line, so charts use the nearest teal that passes.

### 4.2 Type

Inter for Latin letters and all digits, IBM Plex Sans Arabic for Arabic. Both are under the SIL Open Font License.

| Style | Size / line | Weight |
|---|---|---|
| Display (public site, large sizes scale with the screen) | 30 / 44 and up | 600 |
| Page title | 20 / 32 | 600 |
| Section title | 15 / 24 | 600 |
| Body, table | 14 / 24; 15 on phones | 400 |
| Label | 13 / 20 | 500 |
| Metadata, the smallest size | 13 / 20 | 400 |
| Key figure | 26 / 34, equal-width digits | 600 |

Digits stay Latin, as approved. No letter-spacing on Arabic. Inputs are 16 px on phones so that iOS does not zoom.

### 4.3 Space, shape, depth

| Group | Values |
|---|---|
| Spacing | 4, 8, 12, 16, 24, 32, 48, 64 |
| Radius | 6 controls, 8 panels, 10 sheet and dialogs, 12 top corners on phones |
| Lines before shadows | Panels have a hairline and no shadow. Shadows only on menus, dialogs and toasts |
| Targets | 36 desktop, 44 phone |
| Width | Sidebar 248, collapsed 64, side panel 360, dialog 480, form drawer 440 |

### 4.4 Motion

| Use | Time | Why it moves |
|---|---|---|
| Hover, press, tooltip, menu | 150 ms | Answers the hand |
| Page content, dialog, toast | 200 ms | Shows what is new |
| Drawer, side panel, sidebar, moved card, ring filling | 240 ms | Shows where a thing came from or went |

One easing, no bounce, nothing loops except loading. Under reduced motion everything is instant. Amounts never count up: a wrong figure must not appear even for a moment.

**Library:** CSS and Radix cover all of the above, and the preview uses no animation library. Motion (formerly Framer Motion) is considered in module 2.7, only if dragging needs it, because every page would otherwise pay for it.

### 4.5 Right to left

Layout, panels, chevrons and progress mirror. Clocks, check marks, the ring and the logo do not. **Time on charts runs left to right in both languages:** when mirrored in the first draft, growth looked like decline. References, phones and amounts are isolated so their order never breaks.

## 5. Component architecture

Three layers in `packages/ui`, as today. Screens import only from it and hold no colours of their own.

| Layer | Exists | UI-1 | With the first module that needs it |
|---|---|---|---|
| **Foundations** | Tokens, type, icons, contrast tests | New light and dark values, new fonts | — |
| **Components** | Button, icon button, text, list, phone and code fields, checkboxes, dialog, drawer, status tag, skeleton | Restyle all; dropdown menu, tabs, tooltip, toast, breadcrumbs, pagination, filter chip, segmented control, side panel, avatar | Money field (3.3), date picker (2.8), searchable list (2.4), file upload (2.2) |
| **Patterns** | Page header, section, table, states | Dashboard and detail-page layouts; app shell with collapsing sidebar, phone bar; data table with sort, filter, paging, columns and optional selection; filter toolbar; form section with unsaved-changes guard; timeline; activity list | Board (2.7), calendar (2.8), document viewer (2.2) |
| **Domain** | Evidence strip, commission lines, two-person gate, disclosure panel, property card and drawing | Evidence ring | Request map (2.7), receipt ledger (3.4) |

- **Tables:** filters, sort and page live in the address, and the server does the work, as document 12 says. Selection exists only for assigning requests. **Money and approvals never get bulk actions.**
- **Screen sizes:** the full layout from 1180 px. Below that, a tablet gets the sidebar as icons and the side panel from the bottom. Below 860 px, a phone gets a bottom bar, rows as blocks and dialogs from the bottom.
- **Language:** one typed catalogue for each language. Arabic is complete by definition, and a missing English line fails the type check. The API keeps its Arabic `message`; the interface translates its stable `code`. Areas and property types are translated by `code`, so no database change is needed.
- **New dependencies in UI-1:** the two fonts only. Dragging and chart libraries are decided in the module that needs them. The preview's charts are plain SVG.

## 6. Requested modules against the approved scope

"Demo" means a marked screen under `/design` with invented data, never shown to staff as real.

| In the brief | In the approved scope | Release | Real data from module |
|---|---|---|---|
| Dashboard | Home by role, sales page | R1 | Grows from 2.4; money figures 3.4 and 3.5 |
| Properties | Yes, with field entry and reviews | R1 | 2.4 |
| Leads and CRM | Yes, one inbox for all sources | R1 | 2.7 |
| Viewings | Yes | R1 | 2.8 |
| Referrals | Yes, inside the inbox | R1 | 2.9 |
| Deals | Yes | R1 | 3.1 |
| Contracts and documents | Yes, inside the property and the deal. No separate section | R1 | 2.2, 3.2 |
| Commissions and collections | Yes | R1 | 3.3, 3.4 |
| Staff | Yes | R1 | Done in 2.1 |
| Audit log | Yes | R1 | The data exists. **No module builds the screen** (D-37) |
| Notifications | Yes | R1 | **No module builds them** (D-37) |
| WhatsApp | Sending, delivery state and webhooks | R1 | 2.3. A chat window is not in the scope, so none is drawn |
| Reports | The sales page | R1 | 3.5 |
| **Owners, clients, brokers as sections** | **Not in the route map.** Their data lives in the property, the request and the agreement. Portals are R2 | — | Not shown. A contact directory would be a new requirement and touches the identity rules |
| Property matching | Client portal | R2 | Not shown |
| Claims | Opened by hand in R2, decided in R3 | R2, R3 | Not shown |
| Settings | Policy screen. In R1 values change by an audited command | R3 | Not shown |

The sidebar keeps the four approved groups, which already cover the brief's seven. Sections appear by permission, and nothing is a dead link.

**"Revenue" on the dashboard** is not one number at Madar. The home page shows the three defined in document 12, each labelled net or gross: expected, approved but uncollected, and collected.

## 7. Plan

Each stage ends with a report and a stop.

| Stage | Contents | Done when |
|---|---|---|
| **UI-1** Design system and shell | Tokens, fonts, language catalogue, restyled components, the UI-1 columns of §5, the shell, both login pages, the staff page finished with D-27, focus bug, `/design` rebuilt, documents 11 and 12 updated | All suites pass; accessibility checks pass in both languages and both themes; sizes from 360 to 1920 px; owner approves `/design` |
| **UI-2** Core screens | Demos of home, properties, inbox, viewings and deals. The approved public home in the new identity | Owner approves each |
| **UI-3** Advanced screens | Demos of commissions, contract versions, message states, notifications, sales, audit log | Owner approves each |
| **UI-4** Motion | Only what use of the real screens shows is missing | Under 250 ms, reduced motion respected |
| **UI-5** Quality | Keyboard, NVDA in Arabic, phones, load times | Findings closed |

**My proposal for order:** UI-1 and UI-2 now, then return to module 2.2. The demo screens of UI-3 are drawn just before their modules, when their open business decisions (D-01 to D-06, D-15) are settled. Drawing them earlier risks approving a screen that the answers then change.

## 8. Risks

| Risk | Response |
|---|---|
| Demo screens are mistaken for working features | A "demo data" mark on every one; only under `/design` on the staff site; never in the sidebar |
| The redesign breaks working login and staff flows | Their browser tests stay and must pass unchanged in meaning |
| More fonts slow the first page | Preload two files only, and compare layout shift and load time with today's |
| The request map is unfamiliar | It has a table view and a written count per stage. If staff do not read it in use, plain bars replace it |
| Two languages drift apart | Missing lines fail the type check |

## 9. How the preview was checked

Six screens, each in Arabic light and English dark, at 1440, 1366, 1024 and 390 px (48 combinations): no accessibility violations found by axe and nothing wider than the screen. Search, filters, sorting, paging, columns, moving a request, blocked moves, assigning in bulk, the form with its errors and unsaved warning, and confirming a deal were all run by script. The demo data was compared with the roles in document 07 and the rules above, and five mistakes in it were corrected. This proves the preview, not the product. It was not checked with a screen reader or on a real phone.
