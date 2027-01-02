# 09 — Security and Threat Model

## 1. What an attacker, or an insider, would want

| Asset | Why it matters | Likely actor |
|---|---|---|
| Client identity and budget | Lets an owner or broker bypass Madar | Owner, broker, leaving employee |
| Address, plot, owner phone | Lets a competitor or client bypass Madar | Scraper, client, employee |
| Evidence (ACK, consent, attendance) | It is the legal basis for revenue | Employee with an incentive, disputing party |
| Commission lines and receipts | Direct money | Employee |
| Contracts, IDs, tax cards | Legal exposure | Outsider |
| Message budget | Fraud by sending codes at scale | Bots |

The main threat to Madar is **bypass and insider misuse**, more than classic outside attack.

## 2. Trust boundaries

Browser → Workers → Supabase; providers → webhooks; staff devices → staff host. Nothing sent by a browser is trusted: price, rate, amount, role, owner ID and listing state are always re-read on the server.

## 3. Threat register

| ID | Threat | Controls | Residual |
|---|---|---|---|
| T-01 | Reading another person's lead, deal or file by changing an ID | RLS, scope check, 404 outside scope, random public slugs, cross-role test suite | Low |
| T-02 | Owner or broker API leaks client identity (BR-21) | Fixed-column functions, strict response schemas, a test that scans every owner and broker response for seeded names, phones and budgets | Low |
| T-03 | Public leak of address or owner (BR-30), including photo GPS and signs in images | ADR-015, image re-encoding, media review before publishing | Medium: a photo can still show a sign |
| T-04 | Privilege escalation through Supabase REST | `app` schema unexposed, functions self-authorise, roles read from the database, no user-writable claims | Low |
| T-05 | One person completes both sides of a control | Database checks per person, including past deal owners | **Collusion of two people remains** |
| T-06 | Two accounts for one employee | One staff record per person, created by top management; work number required | Medium: procedural |
| T-07 | **Collector fakes owner consent** by entering their own number | Built in 2.5: the number cannot be a staff work number, other properties with the same number are counted for the reviewer, only a reply from that number counts, and a reviewer can record a call. **Not built:** the follow-up message with the terms | Medium |
| T-08 | Code guessing | HMAC-hashed code, 3 attempts counted atomically, 5 minutes, purpose-bound, one live challenge per phone and purpose | Low |
| T-09 | Message pumping: making us pay for codes to many numbers | 3 per phone per hour, device and IP limits, Turnstile on every send from the public site (D-119), Egyptian mobile prefixes only, daily cost cap on public traffic | Medium |
| T-10 | Locking a victim out by using up their hourly codes | The request is still saved without a code; limits also apply per sender device. Staff codes can be requested only from the staff hostname, behind Cloudflare Access, and count separately | Medium |
| T-11 | False leads through "continue without a code", creating provisional protection for a stranger's number | Turnstile on the public forms (D-119), per-device limit, provisional state only, lapses in 7 days, no commission line, no attendance | Low |
| T-12 | Forged or repeated webhooks and commands | Signature checked on the raw bytes before anything is read, unique event keys, a state that only moves forward, idempotency keys. *Built in 2.3.* | Low |
| T-13 | Two deals at once, double collection, double approval | Row locks, unique indexes, amount check inside the lock | Low |
| T-14 | Contract swapped after approval | SHA-256 per version, approval and receipt tied to the version ID | Low |
| T-15 | Malicious upload | Size and type limits, magic bytes, scan, quarantine, download with `Content-Disposition: attachment`. *Built in 2.2.* A new virus that the signatures do not know yet still passes | Low |
| T-16 | Stored script injection | React escaping, no raw HTML, strict CSP, server length limits | Low |
| T-17 | Session theft | HttpOnly host-only cookies, separate staff host, `aal2`, short access token, revoke on deactivation | Low |
| T-18 | Request forgery | SameSite, `Origin` check, custom header | Low |
| T-19 | Employee exports the client list before leaving | Area scoping, no bulk export of clients in R1 (the incentive file of 3.5 exports collections and staff, for finance), audited reads of contact details, alert on unusual volume (built: D-118), instant deactivation | Medium |
| T-20 | Secret leak | Cloudflare Secrets per environment, secret scanning in CI, build test that browser bundles contain no secret names | Low |
| T-21 | Log or audit tampering by a database administrator | Batches sealed with a chained hash; the latest hash stored elsewhere (the worker seals every minute and checks the chain daily; each seal is copied to a locked R2 bucket, D-120) | Medium: detectable, not preventable |
| T-22 | Personal data in logs, queues or error reports | IDs only in queues and audit; logger redaction; a test looks for the login code in every table and log line | Low |
| T-23 | Forged paper ACK | Scan required, recorded by name, approver sees the method, paper methods reported separately | Medium |
| T-24 | **Exhausting the daily message budget so that staff cannot log in** | Staff login has its own reserve that public traffic cannot touch; open staff sessions keep working; alert at 80%. **Since D-43 there is no second path while WhatsApp itself is down** (D-44) | Medium |

## 4. Baseline controls

- **Rate limits:** Cloudflare rules at the edge for volume; database counters for exact business limits (BR-15, 66).
- **Keys:** the Supabase secret key exists only in the API and worker. The browser receives no Supabase key at all.
- **Code storage:** HMAC-SHA-256 with a server secret. A plain hash of six digits can be reversed instantly.
- **Comparison:** constant time.
- **Error messages:** never reveal whether a phone is registered.
- **Staff recovery:** a second executive resets TOTP; audited; all sessions are revoked. Remaining risk: a thief with the work SIM who talks an executive into a reset. The screen tells the executive to confirm first.
- **Dependencies:** lockfile, automated updates, audit in CI.

## 5. Privacy (Law 151/2020)

Privacy text version and purpose are stored before any number is kept (BR-64). Service messages and marketing need separate consent. A customer takes their own copy and asks for anonymising from their account; top management decides ([37](37-privacy-report.md)). Evidence is kept, with no period until L-03. The hosting-country question (L-01) must be closed before real data is stored.

## 6. Verification

RLS tests per role, an endpoint × role matrix, a response leak scanner, concurrency tests and an independent security review before R1.

## Public site, built in 2.6

| Threat | Control | Left open |
|---|---|---|
| A private fact reaches a visitor | Every public answer is made by one function that lists the public fields; tests search pages and the sitemap for seeded private values | Free value «permitted activity» typed by staff |
| A photo shows the place | Hidden data is stripped by the server; the publisher sees every photo whole and confirms | Only a person can see a sign or a plot number |
| A withdrawn photo stays reachable | Served by the API, which asks the database each time | Browsers may keep what they already loaded |
| Heavy automated reading | None in the application | Edge rate limit with deployment |

## Referrals and adverts, built in 2.9

| Threat | Control | Left open |
|---|---|---|
| Using the form to learn whether a number is known | The same answer in both cases | |
| Keeping an owner’s details after a refusal | Erased in the same step; no copy in the audit log, messages or notifications (tested) | Database backups, L-03 |
| Flooding the form, or sending messages to a stranger’s number | The limits of the request forms | No bot check; the referrer’s number is not verified (D-60) |
| A link that runs code when staff open it | Only `http` and `https` are accepted | The site it leads to is unknown |
| Publishing an advert’s property without the owner | Publishing is refused for that source | |
| Staff taking a referrer’s place | The two sources are never picked by hand, and a number waiting on a referral or advert is refused when typed (D-61, D-65) | A different number of the same owner. The refusal tells anyone who may add a property that a number is known |

## Attendance, built in 2.8

| Threat | Control | Left open |
|---|---|---|
| Staff recording a visit that did not happen | The code goes only to the client's number; it is in no answer to staff, audit row or stored message | A person with database access can read the code of an open viewing |
| Guessing the code | Three tries, then a new code is needed | No limit on how often a viewing is set again; each time is audited |
| Recording before the day or without the acknowledgment | Refused in the database (BR-17, D-40) | |
| Two records of one visit | One record per viewing | |

## Public request forms, built in 2.7

| Threat | Control | Left open |
|---|---|---|
| Flooding the team or a person's WhatsApp | Limit per phone, device and address; one submission per filled form | No bot check; edge limits come with deployment |
| Asking whether a number is a client | The same answer for known and unknown numbers | |
| Changing another client's record | A form never renames a contact; a different name shows only to staff | |
| Requesting for someone else's number | Protection is provisional until that number replies to that message (BR-50) | The reply was tested only with imitated Meta messages |
| Agreeing to other figures than shown | The form returns a hash of the text; the database compares it | |
| Staff reading client details | Permission and area scope in the database; every list and record read is audited | |

## Role verification (BR-04)

| Threat | Control | Left open |
|---|---|---|
| Claiming to be a broker or a company | No role counts before a person with `role.verify` has seen a clean paper | The paper is judged by eye; no register is queried |
| A broker claiming an owner who never agreed, or using the form to message strangers | Nothing is published without the owner's answer from their own number (a fresh code or a reply) and two reviews; daily limits per broker and per owner number (D-152) | A broker can still learn that a number cannot be taken here, not why (D-151) |
| Learning who else uses a company | The answer and the person's own page never depend on other requests | The reviewer is told how many others asked |
| Staff reading identity cards out of curiosity | Only `role.verify` sees that the paper exists; every view and download is audited | National ID scans are now stored: this makes L-01 and anonymising more pressing |
| Flooding the queue | Five requests a day for a person | Turnstile stands at sign-in, not at the role request itself |

## Review before R1, phase 5A

Made by the same engineer who built the system, so it is **not** the independent review that the release gate asks for.

| Looked at | Result |
|---|---|
| Secrets in the Git history | None found; CI repeats the scan |
| Dependencies | Production dependencies pass the CI audit (nothing high) |
| Design showcase pages | Some were reachable outside development. All are now closed there |
| HTTPS | `Strict-Transport-Security` added |
| Request size | JSON bodies are limited to 128 KB |
| Direct database access with a browser key | Tested on a real Supabase: exactly the intended reads, no writes |
| Insert-only tables, concurrency | Listed by a snapshot test; CC-10 added |

Not built and needed before a public launch: the remaining monitoring controls.
