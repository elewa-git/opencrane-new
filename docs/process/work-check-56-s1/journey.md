# Fresh install check

**Date:** 10 December 2026
**Source:** `43ff7871c92e6f933b49f5f1bd616f1942302a45`
**Environment:** planned fresh secondary development stack, slot 1, stand-in model
**Journey result:** NOT RUN — the two-hour stack wait limit was reached

## Cause and change

The first check failed. The Global card stayed at 9 cents settled and 26 cents
reserved while the list showed 38 cents held. Recording a one cent resolution did
not change the card. The saved budget worker log shows that the worker had exited
after a NATS read timed out. The totals endpoint kept returning its last PostgreSQL
row. The hold list read newer events from the event store.

The totals endpoint now loads that row and applies budget events after its saved
position before returning. It uses the existing TypeScript accounting function and
writes no business state. If the new events cannot be read, the endpoint returns
unavailable. Responses cannot be cached. No worker retry or timeout was changed.

The test was committed first. With the original reader, saving a 12 cent hold left
the reported reserved total at zero. The fixed test checks each new hold and charge,
unknown outcomes, evidence-backed resolution, duplicate settlement, repeated reads
and rebuilding the projection. The HTTP test checks the current amount, member
refusal and an unavailable event store.

## Acceptance map

| Acceptance line | Evidence | Result |
| --- | --- | --- |
| Final streamed usage settles once at the reserved tariff, including cache rates. | `gateway.test.ts` checks streamed settlement and cached input; `pricing.test.ts` checks cached rates. `accounting.test.ts` checks totals after settlement and a repeated settlement. | PASS in tests; live check pending. |
| Missing usage, transport failure, unknown tariff or lost computer keeps the hold and shows “Outcome unknown”. | `gateway.test.ts` and `reconcile.test.ts` check retained holds. `accounting.test.ts` checks that the unknown hold remains in the totals. | PASS in tests; live check pending. |
| Gateway log time cannot change the reservation's charging month. | `reconcile.test.ts` now has two timestamp cases: a month boundary with dropped fractional zeros, and a malformed value. Both include duplicate records and check the original reservation month. | PASS. |
| An Owner or Admin resolves with evidence once. Checking status reads the saved result. Conflicting evidence stays held. | `reconcile.test.ts` checks competing operators, restart, replay and refused evidence. `accounting.test.ts` checks one charge and release of the hold. The existing server and web tests check saved status reads. | PASS in tests; live check pending. |
| The safe resolution view works on desktop and phone without conversation details or credentials. | The existing web tests cover the form, refusal, pending save and status read. | Live check pending at 1280 and 390 px. |

## Fresh-stack journey

**NOT RUN.** The stack wait ran from 10:15 to 12:15 UTC. Slot 1 was occupied
for much of that time. Other periods had a free slot but load above 8. Two
completed quiet windows led to refused claims. The launcher lock was later
confirmed to belong to another startup. No claim succeeded for this task, and no
stack was started or stopped by it. Slot 2 was not used.

The poll initially also required the slot to stay free for three minutes. That
extra restriction was removed: the rule requires three minutes of low load and a
free slot at claim time. The original wait deadline was kept throughout.

`origin/main` moved during the wait. The rebase completed onto `42ca39653`.
The receipt and README diagram were restored, preserving the new Memory description.
Both focused test runs passed after the rebase. No product fix was needed during it.

The new 1280px and 390px checks are **NOT RUN**. The new dispatcher timeout count
is **NOT RUN**, because this task had no running dispatcher. There are no new live
screenshots. The feature is not qualified by this change.

[Small result summary](result.json)

## Local gates

- **PASS:** changed tests twice. First run: 40 model tests and 46 server tests.
  Second run: all 86 tests together. After a shared-log correction, all 67
  spending and company-account read tests passed twice. All 10 integration facts
  tests also passed twice. Tests used the shared disposable PostgreSQL
  service and real disposable NATS fixtures.
- **PASS:** workspace, package and dev-stack typecheck. Server typecheck and ESLint
  also passed after the shared-log correction.
- **PASS:** event catalogue, knip, changelog, ESLint on all changed code files,
  Markdownlint and the whole-stream-read check.
- **PASS:** public privacy and secret scans before the product commit.
- **PASS:** `ci-ok` before the rebase, at product source
  `3ca6a1f4059c200b71d6cf6152ecb0a8498e18e6`, including all four test shards.
  The published head is checked separately on PR #1290.
- **NOT RUN:** independent review. This receipt records only the builder's checks.

All tests, lint and typecheck ran with `nice -n 10`. No full root test suite ran.

## CI correction

The first CI run caught a logging mistake in this change. Adding a raw exception
at the shared integration error handler exposed private canary text in existing
company-account and integration facts tests. The original safe logging was restored.
The money reader did not change. No privacy assertion was weakened.

## Earlier check

The first installation used source `af87e576e67231e894291a74cc8af267290f92ae`
and the stand-in throughout and had **0** dispatcher lines
saying “timeout exceeded when trying to connect”. Its startup browser checks failed,
then the spending steps continued on the same installation. The member was refused;
the Owner saved evidence and an amount. The totals mismatch made that check FAIL.
Slot 1 was stopped afterwards.

The earlier screenshots remain below. They show the failure, not the fixed result:

- [Original list and totals at 1280px](screenshots/spending-holds-1280.png)
- [Original unknown hold at 1280px](screenshots/unknown-detail-1280.png)
- [Original evidence form at 390px](screenshots/resolve-form-390.png)
- [Original saved resolution and unchanged totals](screenshots/resolution-status-1280.png)

Raw logs stay outside the repository. The earlier budget worker failure is in
`budgets.log`. The load and slot samples are in `quiet.log`.
