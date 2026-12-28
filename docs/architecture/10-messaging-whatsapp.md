# 10 — Messaging and WhatsApp Integration

## 1. Scope

The spec makes **SMS the primary channel for codes** and WhatsApp the fallback and conversation channel. Both are needed in R1 (C-48). Business modules ask for a message type; `messaging` decides channel, template and fallback.

```mermaid
flowchart LR
  M[Business command] -->|same transaction| O[(outbox)]
  O --> Q[(Queue)] --> C[Consumer]
  C --> P{Opt-in, limits,<br/>still relevant?}
  P -->|no| X[Mark skipped]
  P -->|yes| A[Adapter: SMS or Meta]
  A --> L[(messages)]
  A -->|429 or 5xx| Q
  Q -->|retries used| D[(DLQ)] --> T[Staff task]
  META[Meta webhook] --> H[Verify signature] --> E[(webhook_events)] --> L
```

"Still relevant?" matters: a viewing reminder delayed by an outage must not arrive after the viewing.

## 2. Delivery states

`queued → accepted → sent → delivered → read`, or `failed`, `expired`, `skipped`.

- `accepted` means only that the provider's API took the message. The interface must say **"قيد الإرسال"**, never "تم التسليم".
- `delivered` and `read` come only from webhooks. Events can arrive out of order, so a state never moves backwards.
- A failed WhatsApp message triggers SMS only when the type allows it.

## 3. The code + disclosure problem (C-51)

BR-48 and BR-69 want one message with the **code, the rate and a link**. Findings:

- Meta: apps that send one-time codes [must use an authentication template](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/authentication-templates/authentication-templates/).
- Twilio documents that the body of these templates [is preset, and URLs, media and emoji are not allowed](https://www.twilio.com/docs/content/whatsappauthentication).
- A template found to be in the wrong category can be [rejected](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization).

So a WhatsApp message cannot hold the code and the disclosure together. Proposed design, pending D-21:

| Purpose | SMS | WhatsApp |
|---|---|---|
| Login | Code | Authentication template |
| Viewing ACK | Code + rate + link in one message | **Disclosure with a «موافق» reply button, no code** |
| Owner consent | Code + rate + example + link | **Terms with «موافق» and «مش موافق» buttons, no code** |
| Pending ACK | — | Same disclosure with «موافق» (BR-50) |

The reply is accepted as evidence only if it comes from the same number **and** refers to that exact disclosure message (by button payload or quoted message ID). A bare "موافق" with no reference goes to a coordinator, because it could answer something else.

**Not verified:** that Meta will approve these consent texts as *utility* templates. They must be submitted early. If they are rejected, the fallback is SMS with the link.

The screen always shows the full disclosure before the code button (BR-47), so the evidence does not depend on message length alone. Arabic SMS allows 70 characters in a single message and 67 per part, so the ACK text will be several billed parts. This affects the daily cost cap.

## 4. Message catalogue

| Event | To | Channel | Category | Rel. |
|---|---|---|---|---|
| Login code | User | SMS, then WhatsApp | Authentication | R1 |
| ACK code | Seeker | SMS | — | R1 |
| ACK disclosure (fallback or pending) | Seeker | WhatsApp | Utility, unverified | R1 |
| Owner consent | Owner | See §3. The appendix proposes WhatsApp first, then SMS | Utility, unverified | R1 |
| New inbox record | Area staff | In-app + WhatsApp | Utility | R1 |
| Follow-up reminder | Sales | In-app | — | R1 |
| Viewing confirmed + attendance code | Seeker | WhatsApp | Utility; see note | R1 |
| Viewing confirmed | Owner | WhatsApp | Utility | R1 |
| Referral received | Referrer | SMS | — | R1 |
| Representation request | Owner | SMS + link | — | R1 by staff, R2 self-service |
| Incoming request | Owner | WhatsApp + portal | Utility | R2 |
| Protection ending in 30 days | Management | In-app | — | R2 |
| New or counter offer | Other party | Portal + WhatsApp | Utility | R3 |
| Line awaiting approval | Finance | In-app | — | R3 |

**Attendance code note:** it proves presence, not identity, but Meta's reviewers may still read it as a one-time code. Safer: the message links to a page that shows the code.

**Content rules (spec):** no message to an owner or broker contains the client's name, number or budget. No message contains the exact address. The send function rejects a variable of a forbidden type for that recipient.

The master prompt also mentions deal and payment updates. The spec defines no such messages to customers, so none are included.

## 5. Webhook handling

1. `GET` answers Meta's verification challenge using a stored token.
2. `POST` reads the raw body and checks `X-Hub-Signature-256` with the app secret in constant time **before** parsing.
3. Store the event with a unique provider ID, reply 200, and process from the queue.
4. Duplicates hit the unique constraint and are ignored.
5. Unknown types are stored and ignored, not failed.

## 6. Opt-in, limits and cost

Consent text version, time and source are stored. "إيقاف" stops everything except messages the user has just requested. Limits: 3 codes per phone per hour, plus device and IP limits (values to be set as policy), and a daily cost cap with an alert at 80%.

BR-66 requires the cap and the alert. Stopping at the cap is our proposal, because an alert alone does not limit the loss. The cap is split so that an attack on public forms cannot stop the business (C-53, **proposed**, pending D-10):

| Reserve | Used by | When it runs out |
|---|---|---|
| Public | Viewing requests, "leave a request", referrals, customer login | Sending stops. **Requests are still saved with a pending ACK**, so BR-16 holds. Customers already logged in are unaffected; a new customer login shows a clear message and a contact number |
| Operations | Messages started by logged-in staff, such as owner consent and viewing confirmations | Sending stops and management is alerted |
| Staff login | Codes to active staff numbers, requested from the staff hostname | Never shared with the others. Kept small by the per-phone limit |

Top management can raise a cap through an audited command. If the SMS provider itself is down, staff codes go through the WhatsApp authentication template.

**Values in the first policy version (proposed, to be confirmed by the owner):**

| Setting | Value |
|---|---|
| Codes per device per hour | 6 |
| Codes per address per hour | 60, because offices and mobile networks share one address |
| Daily SMS budget: public / operations / staff login | 500 / 300 / 100 EGP |
| Price of one message part, used for counting | 0.30 EGP, a placeholder until a provider is chosen (D-20) |

## 7. Provider independence

```ts
interface MessageChannel {
  readonly id: 'sms' | 'whatsapp';
  send(message: RenderedMessage, idempotencyKey: string): Promise<SendResult>;
  verifyWebhook(request: RawRequest): Promise<boolean>;
  parseWebhook(body: unknown): DeliveryEvent[];
}
```

Providers do not all guarantee duplicate protection. The consumer records "sending" before the call. After a crash in between, it does not resend codes; it asks the user to request a new one.

## 8. Needed from the owner

Meta business account and verification, a dedicated phone number, a registered SMS sender name with permission for codes, and approved texts from the lawyer.
