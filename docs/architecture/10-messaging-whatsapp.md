# 10 — Messaging and WhatsApp Integration

## 1. Scope

**Built in module 2.3**, see [23-module-2.3-report.md](23-module-2.3-report.md). The specification made SMS the main channel for codes. The owner decided on 29 December 2026 to send **no SMS at all: WhatsApp for codes and conversations, email through Resend** (D-43). Business modules ask for a message type, and the type lists the channels it may use.

```mermaid
flowchart LR
  M[Business command] -->|same transaction| O[(outbox)]
  O --> Q[(Queue)] --> C[Consumer]
  C --> P{Opt-in, limits,<br/>still relevant?}
  P -->|no| X[Mark skipped]
  P -->|yes| A[Adapter: Meta or Resend]
  A --> L[(messages)]
  A -->|refused for now| Q
  A -->|no clear answer| U[Unknown: never sent again]
  A -->|five attempts used| T[Failed + alert]
  META[Meta or Resend webhook] --> H[Verify signature] --> E[(webhook_events)] --> L
```

"Still relevant?" matters: a viewing reminder delayed by an outage must not arrive after the viewing.

## 2. Delivery states

`queued → sending → accepted → sent → delivered → read`, or `failed`, `expired`, `skipped`, `unknown`.

- `accepted` means only that the provider's API took the message. The interface must say **"قيد الإرسال"**, never "تم التسليم".
- `delivered` and `read` come only from webhooks. Events can arrive out of order, so a state never moves backwards. Proof of delivery outweighs an earlier failure, and a late `sent` never hides one.
- `sending` is written before the provider is called. `unknown` means that no clear answer came, for example after a crash. The message is **not sent again**, because the person could get it twice. A later webhook can still settle it.
- `skipped` has a reason: stopped, no consent, budget, or erased.
- Failed and unknown messages raise an alert in `outbox`. Top management sees them as notifications since 2.4 (D-48).

## 3. The code + disclosure problem (C-51)

BR-48 and BR-69 want one message with the **code, the rate and a link**. Findings:

- Meta: apps that send one-time codes [must use an authentication template](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/authentication-templates/authentication-templates/).
- Twilio documents that the body of these templates [is preset, and URLs, media and emoji are not allowed](https://www.twilio.com/docs/content/whatsappauthentication).
- A template found to be in the wrong category can be [rejected](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization).

So a WhatsApp message cannot hold the code and the disclosure together. Design, approved as D-21:

| Purpose | WhatsApp |
|---|---|
| Login | Authentication template |
| Viewing ACK | **Disclosure with a «موافق» reply button, no code** |
| Owner consent | **Terms with «موافق» and «مش موافق» buttons, no code** |
| Pending ACK | Same disclosure with «موافق» (BR-50) |

Before D-43 this was the fallback, and SMS carried code, rate and link together. Now it is the main way, so L-02 (is this reply enough evidence?) has to be answered before go-live. Module 2.5 was built on this design first (30 December 2026).

The reply is accepted as evidence only if it comes from the same number **and** refers to that exact disclosure message (by button payload or quoted message ID). A bare "موافق" with no reference goes to a coordinator, because it could answer something else.

**Not verified:** that Meta will approve these consent texts as *utility* templates. They must be submitted early. If they are rejected, the fallback is a page with the text, or a coordinator.

The screen always shows the full disclosure before the code button (BR-47), so the evidence does not depend on message length alone.

## 4. Message catalogue

Only the login code exists so far. Each module adds its own rows to `app.message_types` and its texts to `catalogue.ts`.

| Event | To | Channel | Category | Rel. |
|---|---|---|---|---|
| Login code | User | WhatsApp. Email as a second way before launch (D-44) | Authentication | R1 |
| ACK disclosure | Seeker | WhatsApp | Utility, unverified | R1 |
| Owner consent | Owner | WhatsApp, see §3 | Utility, unverified | R1 |
| New inbox record | Area staff | In-app + WhatsApp | Utility | R1 |
| Follow-up reminder | Sales | In-app | — | R1 |
| Viewing confirmed + attendance code | Seeker | WhatsApp | Utility; see note | R1 |
| Viewing confirmed | Owner | WhatsApp | Utility | R1 |
| Referral received | Referrer | WhatsApp (the specification says SMS) | Utility | R1 |
| Representation request | Owner | WhatsApp + link (the specification says SMS) | Utility | R1 by staff, R2 self-service |
| Incoming request | Owner | WhatsApp + portal | Utility | R2 |
| Protection ending in 30 days | Management | In-app | — | R2 |
| New or counter offer | Other party | Portal + WhatsApp | Utility | R3 |
| Line awaiting approval | Finance | In-app | — | R3 |

**Attendance code note:** it proves presence, not identity, but Meta's reviewers may still read it as a one-time code. Safer: the message links to a page that shows the code.

**Content rules (spec):** no message to an owner or broker contains the client's name, number or budget. No message contains the exact address. A constraint on `app.message_types` refuses such a value for that audience, and a message must have exactly the declared values.

**The text of the login code** in the specification («كود مدار 123456 …») cannot be used: Meta writes the whole text of these templates itself.

The master prompt also mentions deal and payment updates. The spec defines no such messages to customers, so none are included.

## 5. Webhook handling

1. `GET` answers Meta's verification challenge using a stored token.
2. `POST` reads the raw body and checks `X-Hub-Signature-256` with the app secret in constant time **before** parsing.
3. Store each event with a unique key, reply 200, then process. The key is the message ID **with the state**, because all states of one message share its ID. What fails is processed by the minute job.
4. Duplicates hit the unique constraint and are ignored.
5. Unknown types are ignored, not failed. Only their type is kept.
6. A report can come before the answer to our own call is saved. It waits up to a day for its message, found by our own ID that Meta and Resend send back.
7. Meta may leave the phone out ([business-scoped user IDs](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids)). An "إيقاف" is then matched through the message it answers. If it answers none, an alert asks a person to find out, with Meta's own ID of the sender.

## 6. Opt-in, limits and cost

Consent text version, time and source are stored, and a message that the person did not ask for needs one. "إيقاف" stops everything except messages the user has just requested. Only the person can undo it (D-45, comes with 2.7). Limits: 3 codes per phone per hour, plus device and IP limits (values to be set as policy), and a daily cost cap with an alert at 80%.

BR-66 requires the cap and the alert. Stopping at the cap is our proposal, because an alert alone does not limit the loss. The cap is split so that an attack on public forms cannot stop the business (C-53, **proposed**, pending D-10):

| Reserve | Used by | When it runs out |
|---|---|---|
| Public | Viewing requests, "leave a request", referrals, customer login | Sending stops. **Requests are still saved with a pending ACK**, so BR-16 holds. Customers already logged in are unaffected; a new customer login shows a clear message and a contact number |
| Operations | Messages started by logged-in staff, such as owner consent and viewing confirmations | Sending stops and management is alerted |
| Staff login | Codes to active staff numbers, requested from the staff hostname | Never shared with the others. Kept small by the per-phone limit |

Top management can raise a cap through an audited command. Login codes and all other messages share one count per reserve. A message is paid once, however many attempts it takes.

**Values in the first policy version (proposed, to be confirmed by the owner):**

| Setting | Value |
|---|---|
| Codes per device per hour | 6 |
| Codes per address per hour | 60, because offices and mobile networks share one address |
| Daily WhatsApp budget: public / operations / staff login. In the database the names still start with `sms_cap_` | 500 / 300 / 100 EGP |
| Price of one WhatsApp message, used for counting | 0.30 EGP, a **placeholder**. Set `WHATSAPP_COST_PIASTRES` to Meta's price for Egypt before the first real message |

## 7. Provider independence

```ts
interface MessageChannel {
  readonly id: 'whatsapp' | 'email';
  send(message: { id; to; content }): Promise<accepted | failed (retryable?) | unknown>;
}
interface WebhookSource {
  verify(headers, rawBytes): Promise<boolean>;
  parse(headers, rawBytes): Promise<WebhookEvent[]>;
}
```

| | WhatsApp (Meta) | Email (Resend) |
|---|---|---|
| Protection against duplicates | None: an unclear answer is final | `Idempotency-Key`: an unclear answer is tried again |
| Our ID in their reports | `biz_opaque_callback_data` | Tag `message_id` |
| Tried again | Codes 4, 80007, 130429, 131000, 131016, 131056 and HTTP 429 | Rate limit, server errors, no answer |
| Signature | `X-Hub-Signature-256` | Svix headers, not older than 5 minutes |

Pauses between attempts: 30 seconds, 2, 8 and 32 minutes. **A login code is never tried again**: it exists only in the memory of the request that made it, and the person asks for a new one.

## 8. Needed from the owner

1. Meta business account and verification, and a phone number used for nothing else.
2. The authentication template `madar_login_code` in Arabic with a "copy code" button, approved by Meta. Set `code_expiration_minutes` to 5 and `message_send_ttl_seconds` to 300: [the default is 10 minutes](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/time-to-live), so a code could arrive after it stopped working.
3. A domain verified at Resend, before the first real email.
4. Approved texts from the lawyer.

Secrets go into `apps/api/.dev.vars` on the development machine, which is never committed, and later into Cloudflare Secrets. Never into a chat, an issue or this repository. Outside production a real provider starts only with `MESSAGE_ALLOW_LIST`, and nobody else can be reached.

## Added in 2.6

`property.ready_to_publish` is a notice inside the workspace only, to those who hold `listing.publish` for the area, when a property becomes verified. It sends no message.

## Added in 2.9

`referral_received` (template `madar_referral_received`) carries the referral number, to the referrer only. Nothing is sent to the owner. The text to submit does not promise to report a result, unlike the specification’s (D-64). The template has not been submitted to Meta.

## Added in 2.8

`viewing_confirmed` (template `madar_viewing_confirmed`) carries the date, the time, the meeting point and the attendance code. The code is added when the message is handed to the sender and is not stored with it. The message expires at the viewing time, and a queued one is dropped when the viewing changes or is cancelled. It counts as asked for, so it is sent after "إيقاف" too (D-45). No message tells the client of a cancellation. The owner message is not built (D-57). The template has not been submitted to Meta (D-58).

## Added in 2.7

`ack_disclosure` (template `madar_viewing_ack`) carries the property, the commission and an example, with a quick-reply button. A reply of «موافق» from the same number to that message completes the acknowledgment; a bare word only notifies the coordinators. «ابدأ» or "start" removes a stop (D-45). The template has not been submitted to Meta.

