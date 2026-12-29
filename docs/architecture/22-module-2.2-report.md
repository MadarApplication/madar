# 22 — Module 2.2 Report: Documents, Scanning and the Audit Log

Built on 29 December 2026 on the branch `feat/2.2-documents`, on the development machine only. **Approved by the owner on 29 December 2026, together with D-28** in [03](03-open-decisions.md).

| What to look at | Address | Pictures |
|---|---|---|
| Audit log, for top management | `/audit` | [list](module-2.2/audit.png), [one entry](module-2.2/audit-open.png), [English](module-2.2/audit-english.png), [phone](module-2.2/audit-phone.png) |
| Papers of a record | `/design/documents` | [desktop](module-2.2/documents.png), [phone](module-2.2/documents-phone.png) |

**No product screen uploads a document yet.** A document belongs to a property or a deal, and neither exists before 2.4 and 3.1. Until then the database refuses every upload. The component is finished and is shown on a design page, and 2.4 puts it into the property.

## 1. Completed work

- **Upload.** One file at a time, sent through our API. Permission is checked before the first byte. Type, size and SHA-256 come from the bytes, not from the name of the file.
- **Quarantine and scan.** Every file is closed until ClamAV answers "OK". An infected or password-locked file stays closed for good, and a clean copy can be uploaded in its place.
- **Opening.** A link that works for 60 seconds and always downloads. Each opening is recorded.
- **Versions.** A newer file replaces an older one without deleting it.
- **Audit log screen.** Who did what, when, on which record, and what was refused and why. Filters by period, person, kind of record and result. "Everything about this record" shows the history of one paper or person. The view lives in the address.

## 2. Files

| Folder | Change |
|---|---|
| `supabase/migrations` | `20261229000100_documents.sql`, `20261229000200_audit_list.sql` |
| `packages/contracts` | Documents, audit log, four error codes |
| `apps/api` | `modules/documents`, `modules/audit`, the ClamAV and Storage gateways, checks of a file while it streams |
| `infra/clamav` | The scanner image |
| `packages/ui` | File row, file picker, choice chip, a table that grows |
| `apps/web` | `/audit`, `/design/documents`, the document component, imitations of Storage and ClamAV for the browser tests |
| `.github/workflows/ci.yml` | A real Storage and a real ClamAV |

No new package was added.

## 3. Architecture decisions

| Decision | Why | Cost |
|---|---|---|
| Files pass through our API | One place checks the bytes, and the browser never gets a key of Supabase | The API carries up to 20 MB per upload |
| The scan runs inside `finalize` | No queue exists before 2.3, and 20 MB took 2.4 seconds | If the scanner is away, someone has to press "scan now" until the queue exists |
| A document is stored first and its state is worked out from the scans | A state that is not stored cannot be changed by mistake | One more table to read |
| Signatures older than 7 days count as no scanner | An old scanner says "clean" too easily | Uploads wait if updates stop |
| Links stay at 60 seconds from Supabase | Already approved. Any cached copy ends together with the link | The CDN of the cloud has to be checked on staging |

## 4. Database

Three tables (`documents`, `document_uploads`, `document_scans`), two private buckets, five functions for documents and one for the log. All three tables accept new rows only. The migrations ran from zero in the embedded database and on a real Supabase in CI. **No cloud database was touched.**

`app.document_gate` answers "not found" for every record. Modules 2.4 and 3.1 replace it with the real rules of who may see which paper.

## 5. Business rules

| Rule | How |
|---|---|
| BR-37 audit log | Readable by top management only. No command changes or deletes a row. A refused attempt to read it is itself recorded |
| BR-38 nothing is deleted | Insert-only tables. No endpoint deletes a document |
| BR-67 checked files | Type, size and scan, before anyone can open a file |
| BR-68 second factor | Needed for every document and for the log |

**D-28 is not in the specification.** It asks for allowed types and a maximum size and gives neither. Built as recommended: PDF, JPG and PNG, up to 20 MB, no Word or Excel, no password-locked PDF, and an infected file is kept locked.

Customers appear in the log by account number and not by name.

## 6. Checks

| Check | Result |
|---|---|
| Browser, desktop and phone | 43 runs, all pass. The new one uploads a good file, a wrong type, a virus and a locked file, opens the good one, compares its bytes, and finds the steps in the log |
| API, in Node and in the Workers runtime | 62 passed |
| Database | 67 passed |
| Web units | 32 passed. One compares the words of the log with every action and refusal in the migrations |
| Real ClamAV 1.5.5 in CI | Found the test virus, also inside a PDF. Recognised a locked PDF. Passed clean PDF, JPG and PNG |
| Real Supabase Storage in CI | Upload, copy, link, end of the link, refusal of other types and sizes, and a staff member who goes around our API |
| Lint, types, format, both builds, size of the scripts | Clean. Largest script 66 KB, limit 130 KB |

**Problems found and fixed on the way:**

- CI showed that Supabase ignores the cache setting of a file when it is opened through a link. It sends the end of the link instead, which is what we need, and the test now checks that. The setting stays for every other way to the file.
- A scan that found a virus was shown in the log as "done", in green. It now shows what was found.
- An upload error was announced twice to a screen reader.
- A review before finishing found that older entries of the log could fail to load without a word, so the log looked as if it ended there. It now says so and offers to try again.

**Not run on this computer:** the tests against a real Supabase and ClamAV, because it had less than 2 GB of free memory. They run in CI. The browser tests use an imitation of both.

**On this computer** `pnpm lint` and `pnpm format:check` also read another working copy under `.claude/worktrees` and report its files. Without that folder both are clean, as in CI.

## 7. Known limits

- No product screen uploads yet, as said above.
- There is no preview inside the page. A document is downloaded.
- A scan does not retry by itself before the queues of 2.3.
- An upload that broke off is not cleaned up by itself. The file stays closed in quarantine.
- The log has no search by text, no choice of exact dates and no export.
- Public photos of listings, with their location removed, come with 2.6 (moved from 2.4, see [24](24-module-2.4-report.md) §7).

## 8. Security

- A new virus that ClamAV does not know yet passes. That is why documents are downloaded and never shown inside our page.
- An administrator of the Supabase project could replace a stored file. The fingerprint in the database would show it, but nothing compares it again after the scan.
- Someone who gets a link within its 60 seconds can use it without signing in.
- The hash that seals the log exists since Phase 1. Running it on a schedule and exporting it are not built, so a database administrator could still change recent rows unnoticed.
- Supabase backups do not include files. The nightly copy to R2 needs cloud resources and must exist before real documents are stored.
- The API refuses to start outside development with the address of a scanner, because files would travel unencrypted.

## 9. Remaining

1. Your answer on D-28.
2. Before launch, with your approval of cloud resources: the scan container, the copy to R2, the schedule and export of the log's seal.
3. Your list of reasons for closing a request (D-39), before 2.7.
4. The SMS provider (D-20), before real codes can be sent.

## 10. Recommended next step

Module 2.3: messaging core. It can be built and tested without a provider, behind the interface of ADR-013.
