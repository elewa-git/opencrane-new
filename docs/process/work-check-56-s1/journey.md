# Fresh install check

**Date:** 10 December 2026
**Source:** `651c8f0fe4fab510402d6e75a0ee233951ec77ba`
**Environment:** fresh secondary development stack, slot 1, free stand-in model
**Journey result:** PARTIAL — the Admin path passed; the requested Owner case is NOT RUN

## What changed

The spending card now loads its saved budget row and applies later budget events
before returning totals. It uses the existing TypeScript accounting function and
writes no business state. Failed event reads return unavailable. Responses cannot
be cached. No worker retry or timeout was changed.

The regression now saves a row ending with a 12-cent reservation. It checks the
saved amount, reads the current total, then appends and reads a later settlement.
An in-memory test loader changed `state.sequence + 1` to `state.sequence`. The test
failed at the current-total assertion: expected 12 cents reserved, received 24.
The correct reader passed. The mutation never changed a repository file. The test
was committed first in `6c14659f6`.

The missing-row, omitted-store and wrong-silo branches now use separate, braced
statements. This changes formatting only. The optional test style finding was
left unchanged at the owner's request.

## Fresh installation

The slot and load were checked every 30 seconds. Load stayed below 8 from
14:10:29 to 14:13:29 UTC. Slot 1 was free at the successful claim. Startup used
`claim.sh --id 1`, then `up.sh --fresh --id 1`, with the configured sign-in key
file supplied by path. Slot 2 and the owner stack were untouched.

Startup passed at 14:35:48 UTC. Its core browser checks covered chat, uploads,
spending limits, access refusals and sign-out at 1280 and 390 px. Projection
verification and listener checks also passed. `status.sh --id 1` reported healthy
services. The focused browser driver then used the same installation.

The dispatcher log contained **0** lines with
`timeout exceeded when trying to connect`. Paid model spending was **0 cents**.
Startup and service logs were saved outside the repository before teardown.
The teardown command returned exit 143. A follow-up status check reported `free`,
and Docker showed no running containers for slot 1.

## Focused results

All amounts below are integer euro cents. The starting 28 cents reserved belonged
to two earlier core-journey holds. They remained held throughout this check.

| Width | Stage | Settled | Reserved |
| --- | --- | ---: | ---: |
| 1280 px | Before the normal turn | 15 | 28 |
| 1280 px | Normal turn settled | 16 | 28 |
| 1280 px | Interrupted turn, outcome unknown | 16 | 40 |
| 1280 px | Admin recorded evidence and settled | 17 | 28 |
| 390 px | Before the normal turn | 17 | 28 |
| 390 px | Normal turn settled | 18 | 28 |
| 390 px | Interrupted turn, outcome unknown | 18 | 40 |
| 390 px | Admin recorded evidence and settled | 19 | 28 |

At both widths:

- **PASS:** a normal turn saved a single one-cent charge. Repeated reads kept the same totals.
- **PASS:** an interrupted turn kept its full 12-cent hold and showed “Outcome unknown”.
- **PASS:** an Admin entered a receipt reference, its SHA-256 hash and one whole cent
  through the visible form. The saved resolution removed the hold and added one charge.
- **PASS:** the displayed totals matched the effect list. Each tested call had one
  saved charge, and each manual resolution had one saved resolution event.
- **PASS:** Check again showed the saved settled amount. Repeating the save changed
  neither the receipt nor the totals.
- **PASS:** a member's request with a valid session and CSRF token returned HTTP 403.
  The member also saw “Spending needs the Owner or Admin role.” The hold stayed unchanged.
- **NOT RUN:** resolution by a person with the Owner role. The account called
  `owner` by the stock browser fixture has the Admin role in OpenCrane.

## Harness mistakes

1. The first focused attempt supplied the sign-in provider's user id to a group
   helper that expects OpenCrane's member id. The request returned 403 before any
   focused turn or resolution. Logs were saved. The driver was corrected to read
   `memberId` from the authenticated chat context. The remaining steps ran on the
   **same installation**. No passed turn or resolution was repeated.
2. While checking the receipt after teardown, the stock account's Admin role was
   noticed. The driver had labelled its resolution checks “Owner”. Those labels
   were wrong: they proved the Admin path. The task explicitly requested Owner,
   although the issue accepts Owner or Admin. That case remains NOT RUN. No new
   installation was started to correct a harness mistake.

The second mistake prevents a complete journey PASS. The PR remains a draft.

## Screenshots

The form and saved result below belong to the Admin path. Email text and credential
inputs were masked. The captured Spending views contain no private conversation text.

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Starting totals | [Desktop](screenshots/fixed-before-1280.png) | [Phone](screenshots/fixed-before-390.png) |
| Normal settlement | [Desktop](screenshots/fixed-normal-settled-1280.png) | [Phone](screenshots/fixed-normal-settled-390.png) |
| Unknown hold and totals | [Desktop](screenshots/fixed-unknown-hold-1280.png) | [Phone](screenshots/fixed-unknown-hold-390.png) |
| Unknown hold details | [Desktop](screenshots/fixed-unknown-detail-1280.png) | [Phone](screenshots/fixed-unknown-detail-390.png) |
| Evidence form | [Desktop](screenshots/fixed-evidence-form-1280.png) | [Phone](screenshots/fixed-evidence-form-390.png) |
| Saved resolution | [Desktop](screenshots/fixed-saved-resolution-1280.png) | [Phone](screenshots/fixed-saved-resolution-390.png) |
| Totals after resolution | [Desktop](screenshots/fixed-resolution-totals-1280.png) | [Phone](screenshots/fixed-resolution-totals-390.png) |
| Member refusal | [Desktop](screenshots/fixed-member-refused-1280.png) | [Phone](screenshots/fixed-member-refused-390.png) |

## Acceptance map

| Acceptance line | Evidence | Result |
| --- | --- | --- |
| Streamed usage settles the original reservation once, including cache rates. | Gateway and pricing tests cover streamed usage and cache rates. Both live normal turns saved one charge. | PASS |
| Missing usage, transport failure, unknown tariff and lost computer retain the hold. Late or conflicting records cannot erase charges. | Gateway and reconciliation tests cover these cases. Both live interrupted turns kept their full hold. | PASS in tests; interrupted path PASS live |
| Reservation time determines the charging month. | Two timestamp cases cover the month boundary, dropped fractional zeros, malformed time and duplicate records. | PASS in tests |
| Owner or Admin records evidence once; status reads saved evidence; conflicting evidence stays held. | Reconciliation tests cover refused evidence and competing resolvers. Both live Admin resolutions and status checks passed. The separately requested live Owner case is missing. | PARTIAL for this task |
| Resolution survives restart and replay; the view is safe at desktop and phone widths. | Reconciliation tests cover restart and replay. Both live views, repeated saves and member refusals passed. | PASS in tests and for the live Admin path |

## Local gates

- **PASS:** the strengthened regression passed repeatedly. Its in-memory boundary
  mutation failed with 24 cents instead of 12, as required.
- **PASS:** all 86 focused accounting, reconciliation and server spending tests
  in two complete runs, taking 204 and 139 seconds.
- **FAIL, retained for the record:** the first broad run passed 83 tests and timed
  out in three existing large accounting cases. Host load reached 48 during that run.
  No timeout, assertion or product behaviour was changed to hide those failures.
- **PASS:** full workspace, package and dev-stack typecheck; event catalogue;
  knip; changelog; ESLint on all changed code; Markdownlint; whole-stream-read check.
- **PASS:** privacy and secret scans before the source push.
- **PASS:** `ci-ok` on source `651c8f0fe`, including all four test shards and full CI checks.
  The published receipt commit is checked separately on the PR.

Tests, lint, typecheck and builds ran with `nice -n 10`. No full root test suite
ran locally. These are the builder's checks, not an independent review verdict.

[Small result summary](result.json)

Raw logs and the local driver stay outside the repository. Their file names are
`up.log`, `live.log`, `live-retry-1.log`, `dispatcher.log`, `down.log`,
`status-after-down.log`, `boundary-mutation.log`, `tests-1.log`, `tests-2.log`,
`tests-3.log`, `quiet.log` and `check56-live.ts`.

## Earlier failure

The earlier installation showed 38 cents held in the list while the card still
reported 26 reserved. Its saved resolution did not update the card. The stopped
budget worker had left an old read-table row. That failure led to the current reader.
The earlier screenshots remain historical evidence, not a successful current check:

- [Earlier list and totals](screenshots/spending-holds-1280.png)
- [Earlier unknown hold](screenshots/unknown-detail-1280.png)
- [Earlier phone form](screenshots/resolve-form-390.png)
- [Earlier saved resolution and stale totals](screenshots/resolution-status-1280.png)
