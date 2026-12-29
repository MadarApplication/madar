# 20 — UI-1 Report: Design System and Shell

Built 28 and 29 December 2026 on the branch `feat/ui-1-design-system`, on the development machine only. **The owner approved it on 29 December 2026.** Scope: [19](19-ui-audit-and-direction.md) §7. The system itself is described in [11](11-design-system.md) and [12](12-ui-ux-architecture.md).

| Screen | Picture |
|---|---|
| Staff, with a record open | [staff.png](ui-1/staff.png), [English](ui-1/staff-english.png), [phone](ui-1/phone-staff.png) |
| Changing a work number (D-27) | [number.png](ui-1/number.png) |
| Design system | [design.png](ui-1/design.png), [dark](ui-1/design-dark.png) |
| Public home, new colours only | [public-home.png](ui-1/public-home.png) |

The staff pictures come from the demo page. All names and numbers in them are invented.

## 1. Completed work

- New colours, fonts, components and page frame on every existing page. Navy and gold, and Cairo, are gone.
- The staff workspace speaks Arabic and English. The public site and legal text stay Arabic.
- The sidebar collapses, a tablet gets icons, and a phone gets a bottom bar and a full menu.
- The staff page has sorting, filters, search, paging and a column menu. The state of the list is in the address.
- **A former employee can return and a work number can change (D-27)**, from the database to the screen.
- `/design` is rebuilt: foundations, controls, patterns, Madar's own parts, and whole screens, in both languages and both themes.
- Findings 1 to 7 of the audit are closed, with four parts left for the module that needs them: search and notifications wait for their endpoints, the date picker for 2.8 and the searchable list for 2.4. Finding 8 was dropped with the old work.

## 2. Files

| Folder | Change |
|---|---|
| `packages/ui` | New values in `styles.css`; all components restyled; new: menu, tabs, breadcrumbs, pagination, tooltip, toast, side panel, toolbar, timeline, avatar, evidence ring; the words of components in `text/` |
| `packages/contracts` | Field messages with keys; amount formatting |
| `apps/web` | Shell, both logins, staff page, 404, `i18n/` catalogues, `/design`, four font files |
| `apps/api`, `supabase` | D-27 commands, committed before UI-1. New tests on a real Supabase |
| Root | Two new ESLint rules |
| Documents | 11 and 12 rewritten; 00, 03, 06, 08, 14, 18, 19 and the README updated |

## 3. Decisions made while building

| Decision | Why |
|---|---|
| Changing the language loads the page again | The title and the direction come from the server. A switch without loading would leave them wrong |
| Column choice is kept in the browser | Saving it with the account needs an API change, and nobody has asked for it |
| The staff login keeps its night drawing | D-36 removes drawings from *work* screens. The login is not one. Easy to remove if you prefer |
| Tooltips and messages load on staff pages only | The public pages would download them and never use them |
| No new dependency except the two fonts | As agreed in D-30 |

## 4. Database

No change in UI-1. Migration `20261228000700_staff_return_and_number.sql` (D-27) was committed just before it: two new commands, no new table.

## 5. Business rules

| Rule | State |
|---|---|
| BR-62 staff screen | Now also return and change of number |
| D-11 a number is a customer or an employee | Also holds when an employee changes number at the moment a customer logs in with it |
| BR-68 second factor | Asked again after a return and after a change of number |
| BR-39, BR-47, two-person rules | Same behaviour in the restyled components. They appear on `/design` only, until their modules |

## 6. Checks

| Check | Result |
|---|---|
| Browser, desktop and phone | 24 passed. Includes axe on every design page in 2 languages × 2 themes × 3 widths, and 10 widths from 360 to 1920 px |
| **Real Supabase, local**, all migrations from zero | 17 passed, two of them new for D-27, one a race of 20 rounds |
| Database on embedded PostgreSQL | 50 passed |
| API, including every endpoint with every role | 38 passed |
| Interface, contracts, site, messages | 122, 23, 10 and 3 passed |
| Lint, types, format, both builds | Clean |

Load time was compared with the old version by turns on a simulated slow phone; the table is in [11](11-design-system.md) §3. The public home shows its first text 0.1 to 0.2 s later, and the staff login its largest text about 0.35 s later. That is mostly the price of the two fonts.

**Problems found and fixed on the way:**

- Closing a drawer lost the keyboard focus (audit finding 1).
- A press on "send code" before the page's code had arrived put the phone number in the page address. **This was in the committed version too.**
- The first version of UI-1 sent every component to every page, and the footer of the public home jumped while loading. Both were seen only by measuring.
- One browser test failed once because it was faster than the page on a busy computer. The tests now wait for the page, and 25 repeated runs under load passed.

**Not run:** the CI job on this branch, a screen reader, real phones, Safari and Firefox. They belong to UI-5, except CI, which runs only once a pull request is open.

## 7. Known limits

- The public home has only the new colours and fonts. Its new design is UI-2.
- The dark theme can be seen on `/design` only (D-32).
- Unbuilt sections are plain text in the menu. There is no search and no notifications yet.
- The staff record does not show the last login, because the API does not send it.
- The logo is still a placeholder.
- The staff list is sorted and filtered in the browser, because the API sends the whole team. Later lists will use the server.

## 8. Security

- The login problem above could leave a phone number in browser history and server logs. It is fixed for both logins, with a browser test.
- The language cookie holds only `ar` or `en`. The header that carries it to the pages is overwritten by our own proxy, so a visitor cannot send it, and the public site ignores it.
- `/design` does not exist in production and holds invented data only.
- After a change of number or a return, whoever holds the new SIM can add the authenticator. For a change of number, the screen shows the new number again and asks the executive to check it before anything happens.

## 9. Remaining

1. A first CI run, which needs a pull request.

## 10. Recommended next step

UI-2: demo screens of home, properties, inbox, viewings and deals under `/design`, and the public home in the new identity. Then module 2.2.
