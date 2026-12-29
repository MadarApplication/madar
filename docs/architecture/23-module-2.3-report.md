# 23 — Module 2.3 Report: Messaging Core

Built on 29 December 2026 on the branch `feat/2.3-messaging`, on the development machine only. **The owner approved it on 29 December 2026.** D-44 and D-45 were approved the same day, in [03](03-open-decisions.md).

**No real message has been sent.** There is no Meta or Resend account in the project yet. Both are imitated from their documentation, and nothing was created in Cloudflare or Supabase.

During the module the owner decided **D-43: no SMS at all. WhatsApp for codes, email through Resend.** The module was built that way from the start of its code.

## 1. Completed work

- **One core for all messages.** A business command writes its message in its own transaction. A minute job hands it to a queue, and a consumer decides at the last moment whether it still goes: not too late, not stopped, consent given, budget left.
- **WhatsApp adapter** for the Cloud API, and **email adapter** for Resend. Both pass the same contract tests.
- **Webhooks** of both providers: signature on the raw bytes, each event stored once, states that only move forward.
- **Login codes go by WhatsApp** and are recorded with their delivery state, never with the code.
- **"إيقاف"** stops everything the person did not just ask for.
- **One budget** for login codes and all other messages.
- **A background worker**, the second deployable, with the queue and the minute jobs. It also retries scans that were interrupted, as promised in 2.2.
- The login screens now say that the code comes on WhatsApp.

## 2. Files

| Where | What |
|---|---|
| `supabase/migrations/20261229000300_messages.sql` | Tables, rules and commands |
| `packages/messaging/src` | Interface, both adapters, signatures, texts |
| `apps/api/src/modules/messages` | Sending and webhooks |
| `apps/api/src/jobs.ts`, `src/worker.ts`, `wrangler.worker.jsonc` | Background worker |
| `apps/api/src/channels.ts`, `src/env.ts` | Choice of provider and its settings |
| `apps/api/src/modules/documents/scan.ts` | Scanning, now shared by the API and the worker |

## 3. Architecture decisions

| Decision | Why | Price |
|---|---|---|
| A third answer, "unknown" | Meta cannot recognise a repeated message. Sending again after a lost answer could reach the person twice | Such a message may never have left. An alert is raised, and a later report can settle it |
| Webhook content is removed after processing | It holds phones and texts. The plan said insert-only | The raw event cannot be read again later |
| Webhook events have no queue | The table already keeps them, and the minute job picks up what failed | None found |
| The worker lives in `apps/api` | It shares the gateways and the scan with the API | One package builds two Workers |
| No provider libraries | Each adapter is one request | We follow their changes ourselves |

## 4. Database changes

One new migration, applied to local and CI databases only.

- New: `message_types`, `messages`, `message_events`, `webhook_events`, `message_replies`, `message_stops`. All closed to every signed-in user.
- Changed: `outbox` has a claim time. `otp_sends` lost its channel and cost, which are now on the message. `issue_otp` uses the shared budget.
- The policy values are still called `sms_cap_*`. Renaming them would rewrite versions that must never change.

## 5. Business rules

| Rule | How |
|---|---|
| BR-03, 15, 66 | Same code limits as before. The daily budget now covers every message, with alerts at 80% and 100% |
| BR-21, and the content rules of the messages table | A message type for an owner or broker cannot carry the client's name, phone or budget. None can carry the exact address |
| BR-37 | Every step of a message is kept, including late reports |
| BR-64 | A message that the person did not ask for needs a stored consent |
| BR-67 | An interrupted scan is finished without anyone pressing a button |

**Changed by D-43:** the specification names SMS in BR-16, 48, 66 and 69. For BR-48 and BR-69 the code, rate and link can no longer be in one message, so D-21 is now the main way and not a fallback. It needs the lawyer (L-02) before 2.5.

## 6. Tests

Run on the development machine on the final code:

| Suite | Result |
|---|---|
| Message adapters and webhooks | 25 passed |
| Database, on the real migrations | 96 passed |
| API and background worker | 78 passed |
| Contracts, web units, shared components | 23, 32 and 122 passed |
| Browser | 43 passed |
| Types, lint, format, build, script size (largest 66 KB) | Clean |

The races between workers need a real PostgreSQL and run in CI only (`test-supabase/messages.test.ts`).

Five rules were broken on purpose, one at a time. Four were caught at once by the tests of this module. The shared budget was not: the test covered one direction only. It was strengthened, and now all five are caught.

The clock, the outbox, the queue and the consumer were also run together in Cloudflare's local emulator. A message with a made-up code reached the imitated WhatsApp channel and ended as `accepted`.

## 7. Known limitations

- **Not proven with the real services.** The adapters follow the documentation read on 29 December 2026. The first real message is the proof.
- **WhatsApp is the only way to log in.** While it is down, nobody new can log in, staff included.
- **Email has no use yet.** The channel is ready, but no message type uses it, and the system collects no addresses (D-44).
- Only the login code exists as a message. The others come with their modules.
- Alerts are written but nobody sees them before the notifications of 2.4.
- A queued message can wait up to a minute.
- `GET /messages` moves to 2.7, because a message is shown on its request.
- The meaning of "موافق" is not read yet. The answer is stored with the message it belongs to, for 2.7.
- **For 2.5:** a message must store which version of its text was sent (BR-48). And an owner whose number was typed in by staff has no stored consent, so their first message would be skipped until that rule is decided.
- The price per message (0.30 EGP) is a placeholder.

## 8. Security concerns

- Secrets stay in `.dev.vars` or Cloudflare Secrets, and the background worker does not get the login key.
- Outside production, real messages reach only the phones and emails on a list, and the preview refuses to start with a real provider. Its made-up numbers belong to strangers.
- Turnstile is still missing and is **required before public launch**: every login code costs money.
- Replies and recipients are personal data without a retention period yet (L-03).
- Meta sees the phone numbers and Resend will see email addresses. Both are outside Egypt, which belongs to L-01.

## 9. Remaining tasks

1. Build what was approved: login codes by email as a second way (D-44, before launch) and starting again after "إيقاف" (D-45, with 2.7).
2. Meta: verify the business, provide a number used for nothing else, and submit the template `madar_login_code` with the settings in [10](10-messaging-whatsapp.md) §8.
3. A first real code to your own number, with your permission, after this module is approved.
4. The lawyer's view on the "موافق" reply (L-02), before 2.5.

## 10. Recommended next step

Module 2.4: properties, with the notifications that make the alerts visible. The WhatsApp connection can be tried beside it as soon as the account is ready.
