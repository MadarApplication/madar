# Module 4.4: objections, outside-completion reports, claims and identity reveal

Built on 2 January 2027 on the branch `feat/claims-objections`, on the development machine. The fourth module of R2. **Launch still waits for R1** (C-49). Approved on 2 January 2027, with D-138 to D-142.

## 1. Completed work

- An owner objects once to a live protection of a property they own. Top management keeps or removes it with a reason. The owner sees the result, not the reason (D-138, D-141).
- An owner reports that a property was sold or let outside Madar. The team is told; nothing changes by itself (D-140).
- Claims are opened from a report or by hand, on a protected request, with the acknowledgment, attendance and message dates recorded as references. No referral or decision, which are R3.
- A claim opened in error is withdrawn by someone other than whoever opened it (D-139).
- The client's identity is revealed to the owner only with an open claim, permission and an agreement with the reveal clause (BR-63, D-142). **No current text has that clause, so the reveal is locked in practice.**
- An open claim stops the client's deal from being cancelled (BR-25). An open claim or objection stops the client's data from being erased. The client's export and portal say when they were revealed.

## 2. Screens, with demo data

The reveal screens were taken with the clause switched on in the test data, because no real text has it.

| Screen | File |
|---|---|
| Staff: an objection and a report waiting | [staff-disputes-waiting](module-4.4/staff-disputes-waiting.png) |
| Staff: a claim with the reveal locked | [staff-claim-locked](module-4.4/staff-claim-locked.png) |
| Staff: confirming a reveal | [staff-claim-reveal](module-4.4/staff-claim-reveal.png) |
| Owner: objecting | [owner-objection-phone](module-4.4/owner-objection-phone.png) |
| Owner: reporting a completion | [owner-report-phone](module-4.4/owner-report-phone.png) |
| Owner: what was revealed | [owner-reveal-phone](module-4.4/owner-reveal-phone.png) |

## 3. Database changes

One migration, `20270103000400_claims.sql`, forward only. Five tables of records and one of report outcomes are described in [06](06-database.md). Existing functions were redefined for protection, deal entitlement, erasure blockers, the client's export and the client's request.

## 4. Security

- Row level security is enabled and forced on the new tables; they are reached only through functions.
- Another owner, or a former one, gets "not found" and sees no reveal.
- A reveal is tied to the number it was made to, is audited, and so is each time the owner reads it.
- All new routes answer 404 while the portals are switched off.

## 5. Tests

Run on the development machine: 237 database tests, 143 API tests, 35 web tests, the type check, the linter, the build and bundle check, and all 45 browser runs. One desktop journey covers the objection, the report, the claim, the locked and unlocked reveal, withdrawal by a second person and a claim opened by hand. The journey against a real Supabase stack runs in CI only, because Docker is off on this machine. The line the client sees after a reveal is covered by the API test and was not seen in a browser.

## 6. Open, and what is not done

- D-138 to D-142 are proposed.
- Claim referral and decision, and settlement of a claim, are R3.
- The reveal clause has to be written by a lawyer (L-04). Paper agreements do not unlock a reveal.
- An open objection does not block commission approval (D-141).
