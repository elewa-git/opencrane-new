# Fresh install check

**Date:** 10 December 2026
**Source:** `af87e576e67231e894291a74cc8af267290f92ae`
**Environment:** fresh secondary development stack, slot 1, stand-in model
**Journey result:** FAIL

The normal chat and the uncertain charge both reached the product. An Owner could
record evidence and an amount. The spending totals did not reflect the uncertain
charge or its resolution, so the journey did not pass.

## Acceptance map

| Acceptance line | Code and tests | Result |
| --- | --- | --- |
| Final streamed usage settles once at the reserved tariff, including cache rates. | `libs/models/test/gateway.test.ts`: “settles streamed gateway usage exactly, strips identity, rebuilds PostgreSQL, and rejects invalid calls before the provider”; “settles cached input reported by the real gateway at its discounted rate”. `libs/models/test/pricing.test.ts`: “charges reported cached tokens at the cached rate and selects the tier from total input”. | **DONE** in code and tests. The live normal reply completed. The spending page already included other calls from the stack's built in journey, so its one cent contribution could not be isolated with a before and after total. |
| Missing usage, transport failure, unknown tariff or lost computer keeps the hold and shows “Outcome unknown”. | `libs/models/test/gateway.test.ts`: “retains an in-flight reservation across gateway kill and actor recovery, recording uncertainty after timeout”; “leaves money reserved on settlement failure and retries the recorded effect idempotently”. `libs/models/test/reconcile.test.ts`: “holds lost-computer reservations and still collects late final usage”; “holds unpriceable usage and continues past an unknown model”; “holds incomplete or invalid gateway evidence %s”. | **PARTIAL** live. Stopping the 390px chat left a partial reply. The spending list showed “Usage record missing”; opening it showed “Outcome unknown” and a 12 cent hold. The global reserved total did not match the listed holds. |
| Gateway log time cannot change the reservation's charging month. | `libs/models/test/reconcile.test.ts`: “attributes native gateway usage to the reservation, ignoring log time %s”. This test covers six timestamp values and duplicate records; reservation time owns the month. | **DONE** for the money rule. The timestamp test still has six vectors; this receipt-only change did not trim them as requested in the owner note. |
| An Owner or Admin resolves with evidence once; a status check reads the saved result. Conflicting evidence stays held. | `libs/models/test/reconcile.test.ts`: “records one evidence-backed resolution across competing operators, restart and projection replay”; “refuses insufficient, conflicting, stale and non-admin resolution without releasing money”. `apps/server/test/effect-change.test.ts`: “recovers only the saved resolution after a race, lost reply, expiry, restart and replay”. `apps/web/src/app/spending/spending.spec.ts`: “checks by GET and sends one exact settle POST with the latest CSRF token”; “does not send a second POST while the first resolution is pending”; “reads a 202 through pending to settled without sending another POST”. | **PARTIAL** live. The Owner recorded a one cent settlement with a reference and hash. The effect then read “Settled”, and a second status check had no form. A double click sent one resolution POST. The Global card stayed at 9 cents settled and 26 cents reserved; it did not show the new one cent charge. |
| The safe resolution view works on desktop and phone without conversation details or credentials. | `apps/web/src/app/spending/spending.spec.ts` covers the resolution form, refusal, pending save and status read. The list says requester and assistant details are not shown. | **DONE** for the checked views. The hold list was checked at 1280px and the evidence form at 390px. Neither showed conversation content or credentials. |

## What the person did

1. Started a fresh stack in secondary slot 1 with the stand-in model. The built in
   startup journey hit browser transport failures and a 120 second locator wait.
   The services were healthy, so the product journey continued on the same stack.
2. Signed in as an Owner and a member through the browser. The member sent “Say
   hello briefly.” at 1280px and received the normal stand-in reply.
3. At 390px, the member sent “Say hello again.” and pressed Stop. The partial reply
   remained after reload. The Owner saw a 12 cent hold marked “Usage record
   missing”, then opened it and saw “Outcome unknown”.
4. The member could not open the spending page; the page said “Spending needs the
   Owner or Admin role.”
5. At 390px, the Owner entered 1 cent, a stand-in evidence reference and its
   SHA-256 hash, then submitted. One resolution POST was sent. The drawer showed
   “Resolution recorded” and “Settled €0.01”. A later status check showed the
   same result and no form.
6. The Global card showed 9 cents settled and 26 cents reserved after that save.
   It had shown the same totals before the save, although the list showed three
   holds totalling 38 cents. The new 12 cent hold was not represented in those
   totals, and the one cent resolution did not appear as a charge.

The built in startup journey had already made calls and left two older holds. The
stand-in was used throughout; no paid model was called. The dispatcher log had
**0** lines saying “timeout exceeded when trying to connect”. Slot 1 was stopped
after the screenshots and logs were copied. Slot 2 was not used.

## Designed states

The ticket names SPD-01, SPD-03, SPD-06–09, SPD-20–28 and SPD-30–35. The existing
visual check in `scripts/check-p3-15-spending.mjs` covers the designed spending
screens. This live journey saw the unknown hold, the evidence form, the saved
resolution and the member refusal (SPD-20, SPD-23, SPD-24, SPD-31, SPD-33 and
SPD-35). It did not repeat the other designed states live.

## Screenshots

- [Spending list and totals at 1280px](screenshots/spending-holds-1280.png)
- [Unknown hold at 1280px](screenshots/unknown-detail-1280.png)
- [Owner's evidence form at 390px](screenshots/resolve-form-390.png)
- [Saved resolution and unchanged totals at 1280px](screenshots/resolution-status-1280.png)

The safe startup and service logs are stored outside the repository as
`failure.log`, `last-error.log`, `qualification-failure.log` and the service log
files. They contain the startup browser failure and the journey's service output.
