# Module 4.6: broker portal (BR-32, BR-35, BR-36)

Built on 2 January 2027 on the branch `feat/broker-portal`, on the development machine. The sixth and last portal module of R2. **Launch still waits for R1** (C-49). Waiting for the owner's approval.

## 1. Completed work

- A registered broker adds a property of an owner they represent, with the same form as the owner plus the owner's name and mobile.
- The owner is asked at once. They agree with a fresh code, or refuse, on their home screen; replying to the WhatsApp message still works (D-149, D-150).
- The broker sees each property's standing with the owner and with Madar, adds photos and papers, divides it, and sees the interest in it without the client.
- "My deals" shows the deal, the property, the operation and the stage. No value.
- Anyone who is not a registered broker sees their own referrals and what the other pages need.
- A later yes to another broker ends the earlier one, who is told nothing more about the property.
- A broker's word counts only while their registration is verified, and staff can ask an owner only about a verified broker (D-108).

## 2. Screens, with demo data

| Screen | File |
|---|---|
| Broker: adding a property | [broker-add-form-phone](module-4.6/broker-add-form-phone.png) |
| Broker: sent, waiting for the owner | [broker-add-sent-phone](module-4.6/broker-add-sent-phone.png) |
| Owner: a broker asks | [owner-broker-request-phone](module-4.6/owner-broker-request-phone.png) |
| Broker: properties after the owner agreed | [broker-properties-phone](module-4.6/broker-properties-phone.png) |
| Broker: home | [broker-home](module-4.6/broker-home.png) |

## 3. Database changes

One migration, `20270103000600_broker_portal.sql`, forward only. No new table. A representation may have no staff member, and a login code may be for a representation. The owner's add command now shares its writing with the broker's.

## 4. Security

- Every broker route checks the verified registration in the database; portals off answers 404.
- The owner's code is stored only as an HMAC bound to the one request, and cannot open a session.
- The owner is told the broker's name and the kind and area of the property, nothing the broker typed.
- No response to a broker carries the client, a budget, an offer, a deal value or the owner's data.
- Limits on what one broker and one owner number can receive (D-152).

## 5. Tests

Run on the development machine: database, API and web tests, the type check, the linter, the build and bundle check, and the browser runs with the broker journey. The test against a real Supabase stack runs in CI only, because Docker is off on this machine.

## 6. Open, and what is not done

- D-149 to D-156 are proposed.
- An owner cannot take back a yes in the portal (D-156).
- A broker entry the owner never confirmed still counts as the first record of that number (D-155).
- If the owner stopped our messages, the request is not delivered and the broker is not told (D-156).
- Listings already live are not taken down or flagged when a broker's registration ends (D-153).
- A broker cannot send the owner request again; staff can.
- The owner confirmation message still needs Meta's approval of its template, like the other messages.
