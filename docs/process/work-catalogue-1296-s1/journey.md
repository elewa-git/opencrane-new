# Catalogue renewal journey

Journey on a fresh dev stack: FAIL

## Latest fresh install

Run date: 11 December 2026. Source: `ee476c7664a7afb073ffda0e3a16fcfb2dda1b9b`.
The journey used fresh secondary slot 1 and the free model stand-in. It spent
0 cents. The package stack had stopped, slot 1 was free, and the one-minute load
stayed below eight for more than three minutes before the slot was claimed.

The journey saved 1,000 expired catalogue checks in 10,982 ms. The production
watcher renewed the catalogue in 12,893 ms. Before opening a chat, the harness
waited 155,372 ms for all 18 active projection checkpoints to reach position 1511.
It did not start a chat before that wait finished.

The Memory page saved the synthetic fact. A new chat at 1280 px completed with a
reply in 29,752 ms. The next, separate chat asked Recall for that fact. Initial
Memory refused it at stage `prepare` with `operation_timed_out`, 10,769 ms after
that turn started. The browser wait ended after 123,750 ms. This was a new turn
after all 18 projections had caught up. No turn was resent. Recall at 1280 px and
all 390 px steps were not run after the refusal.

| Latest run step | Verdict | Evidence |
| --- | --- | --- |
| Fresh startup | PASS | Stack reached ready; startup marked long-chat approvals SKIP |
| Seed expired catalogue checks | PASS | 1,000 checks; 10,982 ms |
| Renew catalogue | PASS | 12,893 ms, including models startup |
| Wait for seeded projections | PASS | All 18 reached position 1511 in 155,372 ms |
| Save personal fact | PASS | Memory page confirmed the save |
| New chat at 1280 px | PASS | Reply completed in 29,752 ms; [screenshot](chat-1280.png) |
| New Recall turn at 1280 px | FAIL | `operation_timed_out` at `prepare`; [screenshot](failure.png) |
| Memory refusal count | FAIL | 1; stage `prepare`, reason `operation_timed_out` |
| Reconciliation failures | PASS | 0 |
| Dispatcher timeouts | PASS | 0 |
| Chat and Recall at 390 px | NOT RUN | Stopped after the 1280 px refusal |
| Release slot 1 | PASS | Slot reported free after teardown |

The small [result file](result.json) records the checkpoint positions, timing and
counts. A startup summary and sanitised service logs stay outside the repository.
They are saved as `startup-summary.log`, `server.log`, `dispatcher.log`,
`members.log`, `mcp-catalogue.log`, `conversations.log` and the other service log
files. This run shows a Memory refusal after the seeded projection backlog had
drained. It is a product failure for the owner to assess; this run made no
product-code changes.

Earlier run source: `ea25541195424a1ef442e719a19c088f3171b45b`.
That run used only secondary slot 1. Both fresh starts followed a free-slot check and
at least three minutes with the one-minute load below eight. The pilot was excluded
from that wait and was not touched. Each fresh startup passed its 38 standard checks.
The focused runs used the free model stand-in. Paid spend: 0 cents.

## What caused the original 48-second wait

The original conversation creation returned 200, but its database update finished
47,962 ms later. The update itself took 22 ms. The worker still had 421 catalogue
checks to process, then caught up its child-request tables before returning to
conversations. Those three parts took 26,476 ms, 21,292 ms and 194 ms.

The 1,000 seeded checks took 70,596 ms to pass through the conversation projection.
A projection is a database table rebuilt from saved events. The median handler time
was 46.5 ms for the first 500 checks and 42 ms for the last 500. This code reads only
events after its saved position. It does not read the whole history for each update.
The original queued draft was a harness backlog: chat started before setup had drained.
The [small diagnosis](setup-diagnosis.json) records these measurements.

## Product repair found during qualification

The background installer did read all old `mcp-*` events again on every poll.
The first repair run renewed the catalogue and completed a plain chat at 1280 px,
but Recall failed. Its server log contained one `memory.initial_refused` with
`start_replayed`, and two installation reconciliation failures naming
`event_store_unavailable`. Dispatcher timeouts stayed at zero.

A committed failing regression reproduced the repeated scans with 1,000 catalogue
checks. It also interrupted a read after 100 delivered events. The installer now
resumes after its last completed event position. It advances only after handling
an event, including its discovery check. A failed read or discovery leaves that work
pending. Restart still checks saved history from the beginning.

Both regression cases pass. Across three polls the normal read starts are
`1, 1001, 1001`; after interruption they are `1, 101, 1001`. Each old check is
delivered once. The existing error logs and discovery checks remain in place.
No product deadline, access check or refusal was weakened.

## Earlier fresh install and same-install harness retry

After the product change, a new fresh stack passed all 38 standard checks.
The corrected installer logged zero reconciliation failures throughout this install.
The focused journey seeded 1,000 expired checks and renewed the catalogue in
14,321 ms, including models process startup. The two-second recovery deadline was
unchanged.

The first harness wait covered conversations and child requests. They caught up
in 65,064 ms, but that was not enough: other workers were still processing the
burst. After initial Memory preparation timed out, the members worker still handled
990 seeded checks, personal settings 867, and connection profiles 757.

The harness was corrected to wait for all 18 active projection checkpoints.
Only the remaining chat and Recall steps were retried on the same install.
The catalogue was not seeded again, models were not restarted, and the saved fact
was not written again. Before retrying, all 18 checkpoints were at position 1518,
covering the captured event position. That check took 41 ms.

The retry still failed before a chat reply. Initial Memory refused the start as
`start_replayed`. The [1280 px screenshot](failure.png) shows the failed reply.
The [result file](result.json) keeps the checkpoint positions, refusal totals and
one harness retry. No further repair or journey was attempted after this result.

| Final install step | Verdict | Evidence |
| --- | --- | --- |
| Fresh startup | PASS | 38 standard checks |
| Seed catalogue history | PASS | 1,000 successful conditional appends; catalogue expired |
| Production catalogue renewal | PASS | 14,321 ms including process startup |
| Save a personal fact through the browser | PASS | Normal Memory screen confirmed the save |
| Wait for all active projections before retry | PASS | All 18 through position 1518 |
| Chat at 1280 px | FAIL | `start_replayed` before a reply |
| Assistant Recall at 1280 px | NOT RUN | Chat setup failed first |
| Chat and Recall at 390 px | NOT RUN | Required earlier step failed |
| No initial Memory refusals | FAIL | 2 total: `operation_timed_out`, then `start_replayed` |
| No installation reconciliation failures | PASS | 0 throughout the final fresh install |
| Dispatcher timeout lines | PASS | 0 before and 0 after |
| Release the claimed stack | PASS | Slot 1 released after copying logs |

The assumption that catching up the seeded database tables would make the remaining
Memory start succeed did not hold. Both the two-projection wait and the all-projection
wait failed the chat check. The owner rule requires stopping after two fixes based on
the same assumption fail the same check. Further Memory-start repair needs an owner
choice. This receipt does not claim that Recall works or that the capability is done.

## Local checks

| Check | Verdict | Evidence |
| --- | --- | --- |
| Catalogue and nearby regressions | PASS | 52 tests twice: 69.45 s and 70.96 s |
| Installation history, failure logs and discovery | PASS | 58 tests twice: 47.94 s and 61.14 s |
| Full personal Memory delivery file | PASS | 17 tests twice: 255.65 s and 193.26 s |
| Changed Memory races and final catalogue read race | PASS | 5 cases twice: 61.06 s and 60.92 s; other cases were not selected |
| Remember policy read assertion | PASS | Old full-history path failed the new start-position assertion; restored incremental path passed |
| Root typecheck | PASS | Repeated after the product and fixture fixes; package and dev-stack scripts included |
| Changed-file ESLint | PASS | No errors or warnings |
| Event catalogue | PASS | 179 event types agree |
| Knip | PASS | No unused-code findings; two existing configuration hints |
| Changelog and Markdown | PASS | Branch note present; Markdown clean |
| Whole-stream read guard | PASS | Allowance reduced to 299 |

The initial CI run found a fixture that counted full policy-history reads and
expected one. Remember saved successfully, but the fixture counted zero because
the checked policy was already available. A failing test commit added the saved
position assertion. The repair still requires exactly one policy read, now starting
after that position, and still checks the saved fact through the Memory API.

An optional wider two-file test run was interrupted when it competed with the first
fresh startup. It is not counted as a pass. The changed cases later passed twice.
All local checks finished before the final fresh startup. Tests, lint, typechecks
and builds ran under `nice -n 10`. No full root suite was run locally.
Remote CI is reported on the PR. Independent review was not run by this builder.

## Reproduction and retained evidence

The commands used were `claim.sh --id 1`, `up.sh --fresh --id 1`,
`status.sh --id 1`, and the retained `catalogue-renewal-journey.mjs` browser driver
with `DEV_STACK_ID=1`. The one harness correction resumed only the remaining steps
with `CATALOGUE_JOURNEY_RESUME=1`. Cleanup used `down.sh --id 1` each time.
The driver checks slot ownership, the stand-in provider, browser origin and the
claimed slot's database address before reading projection positions.

Raw logs were copied before teardown. They stay outside the repository as
`startup.log`, `startup-final.log`, `focused-journey.log`, `focused-final.log`,
`focused-remaining.log`, `models-final.log`, `server.log`, `members.log`,
`mcp-catalogue.log`, `conversations.log`, `dispatcher.log` and computer logs.
Only short safe summaries, small JSON results and the failure screenshot are kept here.

## Make it right and work log

The policy, latest registration, renewal and Memory decisions share the existing
incremental reader. Managed publications keep their full gateway binding checks.
The installation poll keeps only a completed position, and retains its existing
conditional appends and safe error handling. The Remember fixture keeps its exact
read count and adds the saved-position assertion. Replaced repeated scans were removed.
No dependency, event type, longer deadline or size-limit override was added.
Shipped source: 146 added plus 35 deleted lines, 181 in total.

Failing test commits preceded the fixture correction and installation repair.
Local gates passed. Qualification then exposed the incomplete harness wait; its
same-install correction showed that the remaining Memory failure needs a new
explanation. Both claimed stacks were released. The worktree remains for review.
