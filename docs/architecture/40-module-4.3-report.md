# 40 — Module 4.3: the owner adds a property

Built on 2 January 2027 on the branch `feat/owner-property`, on the development machine. The third module of R2. **Launch still waits for R1** (C-49). Approved on 2 January 2027, with D-133 to D-137.

## 1. Completed work

- Someone signed in with a phone adds a property from **إضافة عقار**: the whole of it, or parts of it in five steps (data, buildings and floors, shared services, parts for rent, send).
- It arrives as a draft with source "owner". Sales staff of the area are told, complete the address and send it to the usual two reviews.
- The owner adds photos, the ownership paper and a licence, and may later divide a whole property once.
- **عقاراتي** lists what was sent and is not yet verified, with a plain status. Once verified it appears with the other properties (4.2).
- Staff see "the owner" as who added it.
- The same release switch, `PORTALS`.

Not in this module: objections, completion reports and identity reveal (4.4), site access (4.5).

## 2. Screens, with demo data

| Screen | View |
|---|---|
| The first question | [wide](module-4.3/owner-add-choice.png) |
| The form | [wide](module-4.3/owner-add-form.png), [phone](module-4.3/owner-add-form-phone.png) |
| Sent, with files | [phone](module-4.3/owner-add-sent-phone.png) |
| Dividing it | [phone](module-4.3/owner-add-split-phone.png) |
| The five steps | [step 2](module-4.3/owner-add-steps.png) |
| What was sent | [wide](module-4.3/owner-add-submissions.png) |
| Staff | [the property](module-4.3/staff-owner-property.png) |

## 3. Database changes

One migration, `20270103000300_owner_property.sql`. No new table: a second kind of adder for properties and files, a count of buildings, five owner functions, and new versions of the functions that compared the adder. Merging applies it to the preview.

## 4. Found while building

- A property with no staff adder would have let a data collector act on it and read its consent record, and would have told no reviewer about it. Those comparisons were rewritten, and tests cover the collector.
- A returned owner property would have waited for nobody. It now waits for the sales staff of its area.
- A property that was verified and then reopened could have been divided by its owner, under its listings. It cannot.

## 5. Security

- The number comes from the session, never from the form.
- Another account cannot read, divide or upload to a property; it answers 404.
- A draft that staff made with the same number does not appear in the owner's list.
- The owner sees no address, plot, reviewers' notes or staff names.
- Files pass the same gate and scan as staff files.

## 6. Tests

| Check | Result |
|---|---|
| Type check, lint, build, bundle limit | Pass |
| Messaging, contracts, UI, database, web | 25, 36, 122, 236, 35 pass |
| API, with thirteen new tests | 137 pass |
| Real Supabase (Data API, Storage, scanner), with an owner journey | Runs in CI only |
| Browser, on this machine | 45 of 45 passed before the last changes; the journey that holds the owner's was run again after them and passed |

## 7. Open, and what is not done

- D-133 to D-137 in [03](03-open-decisions.md). D-134 affects who earns the incentive.
- **Files cannot be completed on the preview:** it has no scanner, so an owner's upload stays "being checked".
- No message tells an owner what happened; they see it when they sign in.
- The area list depends on the type: Nasr City is offered for commercial types only.
- Not tried on the preview yet.
