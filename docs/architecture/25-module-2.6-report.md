# 25 — Module 2.6 Report: Listings and the Public Site

Built on 29 December 2026 on the branch `feat/2.6-listings`, on the development machine only. **The owner approved it on 29 December 2026**, together with D-50 to D-53.

Nothing was created or changed in Cloudflare, Supabase or Meta. Every property, person and picture in the tests and screens is invented. The picture in the screens is a drawing of ours that stands in for a photo.

> **Correction, 30 December 2026 (found in 2.5):** `test:supabase` did not run the `properties`, `listings` or `requests` files, so what this report says CI proved on a real Supabase with those files was not run at the time. They run since [29](29-module-2.5-report.md), and the rules held.

## 1. Completed work

- **A listing from a verified property.** One per offer. The team sees exactly what a visitor will see before publishing.
- **Publishing by the sales manager**, with the owner's agreement and the version that was looked at. Pausing, confirming availability and updating the public price.
- **Photos.** A reduced copy of a property photo, without its hidden data, shown only while the listing is public.
- **Public site.** Home with the two doors and search, a results page, a page for each listing, a sitemap, structured data and the preview of a shared link.
- **A withdrawn listing** keeps its address, says it is not available and offers up to three similar ones.
- **Notice** to the publisher when a property is verified.

## 2. Files

| Where | What |
|---|---|
| `supabase/migrations/20261229000500_listings.sql` | Tables, the public view, rules and commands |
| `packages/contracts/src/listings.ts` | Shapes of requests and answers |
| `apps/api/src/modules/listings`, `apps/api/src/lib/jpeg.ts` | Endpoints and photo cleaning |
| `apps/web/app/(public)/` | Home, search, listing page |
| `apps/web/app/components/public-*.tsx`, `property-listings.tsx`, `listing-photos.ts` | Cards, search form, staff panel |
| `supabase/tests`, `apps/api/test/{listings,jpeg}.test.ts`, `apps/web/e2e/site.spec.ts` | Tests |

## 3. Decisions

**Approved as built**, in [03](03-open-decisions.md): D-50 (the publisher confirms the owner's agreement until 2.5), D-51 (the public title is made from facts, nobody types it), D-52 (photo copies are served by us, not from a public bucket), D-53 (what may change while public).

## 4. Database changes

One migration, not applied to any hosted database: `app.listings`, `app.listing_status_events` (insert only), `app.listing_media`. Triggers pause listings when a property is reopened or an offer or area is removed. Visitors can call four functions and read no table.

## 5. Business rules

| Rule | How |
|---|---|
| BR-29 | Only verified properties can have a listing, and reopening takes it off |
| BR-30 | One function lists the public fields; no address, plot, map point, owner or name. Frontage is rounded |
| BR-49 | The listing page says that searching and viewing are free |
| BR-58 | Withdrawn listings say so and offer similar ones. Of the seven states only draft, published and paused are used so far |
| BR-72 | A collector can reprice, pause and confirm |
| BR-75, D-07 | Listings from brokers and outside sources cannot be published yet |

## 6. Tests and actual results

| Check | Result |
|---|---|
| Database (PGlite) | 141 passed |
| API | 91 passed |
| Web units, UI, contracts, messaging | 34, 122, 36 and 25 passed |
| Browser, on a production build | 45 passed |
| Types, lint, format, bundle | Clean; largest script 66 KB compressed |
| Real Supabase, PostgreSQL 17, Storage and ClamAV | In CI: one listing journey from draft to reopened property (`apps/api/test-supabase/listings.test.ts`) |

Three rules were broken on purpose, and each time one test failed: a photo visible while paused, publishing without the owner's agreement, and a reopened property staying public.

The browser journey signs in as the sales manager, uploads a photo, publishes, finds the listing as a visitor, searches every public answer and the sitemap for seeded private values, then pauses and checks that the photo address answers 404. It runs against stand-ins for Storage and the scanner.

Screens: [home](module-2.6/home.png), [home on a phone](module-2.6/home-phone.png), [results](module-2.6/results.png), [listing](module-2.6/listing.png), [listing on a phone](module-2.6/listing-phone.png), [staff panel](module-2.6/staff-listing.png), [publish window](module-2.6/staff-publish.png).

## 7. Known limitations

- **The site cannot be launched yet.** A visitor cannot ask for a viewing, leave a request or suggest a property: those come in 2.7 and 2.9, so there are no buttons for them.
- The disclosure of the commission (BR-47) is not on the listing page yet; it belongs to the viewing request.
- No tags on shared links for campaign measurement, and no separate picture for links of listings without photos.
- Search shows districts, not finer places (D-14 is open). No sorting; newest first.
- The approved home also had «إزاي بنشتغل» and «هتدفع إيه». They describe viewing requests and the commission disclosure, which do not work yet, so they are left out until 2.7.
- The sitemap holds at most 1,200 listings.
- Public pages are not cached. Photo copies of removed or unused photos are not deleted from storage.
- The staff home page does not list what is ready to publish; the notice does.

## 8. Security concerns

- A photo can still show a sign, a plot number or a face. Only the person who publishes can catch this, so the window asks them to.
- The title is safe by construction, but the free value "permitted activity" is typed by staff and is public.
- Public endpoints have no rate limit of their own. It is planned at the edge with deployment.

## 9. Remaining tasks

The lawyer before 2.5 (L-02), the WhatsApp connection, D-44 before launch, D-45 with 2.7, and the earlier open items.

## 10. Recommended next step

2.7: requests, the viewing request with its acknowledgment, protection and the inbox. It is what turns a visitor into a client. It needs your decision on D-21 and the lawyer's answer on the approval message.
