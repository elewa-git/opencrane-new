# Catalogue and Memory preparation journey

Journey on a fresh dev stack: PARTIAL

The requested seeded chat and Recall checks: PASS at 1280 and 390 px.
The startup journey: FAIL during an uploaded-file reply. The refusal is recorded
below. The PR stays a draft. No further product repair was attempted after this
qualification, in the final agreed repair round.

## What was measured before the repair

The store contained 1,500 seeded events: 1,000 catalogue checks, 250 member events,
125 settings events and 125 connection-profile events. The ordinary fixture events
were present too. These measurements used the earlier product code and the new
safe timing probes. Raw samples remain outside the repository.

With 4,000 seeded events, reading 3,500 previously unseen checks took 8,711 ms.
That spent the original short access window before the assistant record was read.
The initial preparation was refused. No deadline was increased.

The joined turn test exposed further reads outside the initial loader. Two tool
list reads replayed 3,500 checks in 17,292 ms. Before a signed Memory call, personal
account preparation replayed roughly 3,000 checks in 8,956 ms just to establish
that Memory needs no personal account. Both focused tests failed before the repair.

## Reads and their replacements

| Reader | Earlier behaviour | Current behaviour |
| --- | --- | --- |
| Turn tool list | Read and folded the whole server stream | Uses the existing checked policy reader |
| Personal account preparation | Read the whole server stream before checking account mode | Checks the incremental policy first; personal accounts keep their original history checks |
| Recall preparation positions | Read assistant and catalogue history only to get their positions | Reads those two current positions directly |
| Memory policy checks | Could spend the short window catching up a cold catalogue | Catches up before that window and checks policy again inside it |
| Managed Memory publication | Replayed all saved publication records | Reads later events; keeps every gateway binding check |
| Access and grant records | Repeated scoped history reads | Uses the existing incremental reader, then selects rows at the original access position |
| Supporting fact history | Repeated scope history reads | Uses incremental scope history and keeps later-change and reference checks |

The member and ownership reads already select only the relevant small streams.
Conversation activity already uses its incremental reader. Creation reads select
one event. Personal tool choices read their exact saved position. Those reads do
not grow with unrelated catalogue, member, settings or connection events.

A cold cache still has to read its saved events once. Later reads start after the
last saved position. The reader retains events, never permission results. Remember
still makes one checked policy read throughout its original access check.

## Tests and checks

PASS: both clean repeats passed all 383 tests across nine changed and nearby files.
The repeats took 1,271.75 and 1,306.92 seconds. The original Remember test still
checks exactly one policy read through its original write access check.
The first wider run found fixture assumptions about reads starting at position 1,
shared mutable history between independent cases, and a timing probe wrapping an
existing spy. The repaired fixtures keep exact read counts and add saved-position
assertions. They charge empty broker reads too. Foreign-silo records are refused
by the shared reader before the record-specific checks. Each independent mock case
now has its own reader, as independent real stores do.

Removing the original-position filter failed the unchanged snapshot assertion.
Returning the cached rows directly failed the unchanged copy-protection assertion.
Forcing the old grant reader failed the unchanged saved-position assertion.
All three guards were restored, and the original Remember API check passed again. No access, grant, money, key, Stop, reference or expiry
check was removed. No dependency, event type or longer deadline was added.

## Fresh installation

The seeded journey passed once on this fresh installation, after the startup failure.
The startup journey failed while waiting for an uploaded-file reply to finish.
Its Memory load took 5,074 ms and was refused with `operation_timed_out`. The initial confirmation took 320 ms. The services
remained healthy. The failed turn was never resent. Logs were saved before any
teardown. This is a product refusal, not a selector repair.

The 1-minute host load was 2.87 after the three-minute quiet wait before the claim.
It reached 12.24 during startup. No local tests ran while this stack was live.
Slot 1 was claimed through `claim.sh --id 1`. The stack was started with
`up.sh --fresh --id 1`, checked with `status.sh --id 1`, and stopped with
`down.sh --id 1`. The final status was `free`. Slot 2 is the live pilot and has not
been queried.
The owner stack has not been queried. The free stand-in costs 0 cents.

## Earlier qualification

The earlier fresh installation renewed after 1,000 expired checks. All 18 active
projection checkpoints reached position 1511 before chat. A new 1280 px chat replied.
The next separate Recall turn was refused at stage `prepare` with
`operation_timed_out`, 10,769 ms after turn start. Reconciliation failures and
dispatcher timeouts were both zero. Mobile checks were not run after that refusal.
The owner then authorised measuring and repairing every slow per-turn preparation
read in the final repair round. This work follows that decision.

## Work log

Failing tests were committed before the product repairs. The repairs reuse the
existing event reader and policy fold. Diagnostic output contains fixed step names,
durations and safe refusal labels.
The source repair is `bf0fa5439aea2aacf1f47a34668c7f30a19dc3c2`.
The seeded journey used that source. Subsequent changes update test expectations
and this receipt, not product behaviour. Slot 1 was released before tests resumed.

## Measured repair

All times below are milliseconds. Policy and catalogue columns show the longest
checked read, after the cold catch-up. Each row uses the normal member, settings
and connection-profile shape as well as catalogue checks.

| Step | Before, 1,500 events | After, 1,500 events | After, 4,000 events |
| --- | ---: | ---: | ---: |
| Cold initial preparation, including catch-up | 2,798 | 3,360 | 7,051 |
| Cold catalogue catch-up | 1,919 | 2,406 | 6,177 |
| Checked policy read, longest call | 1,921 | 8 | 5 |
| Checked catalogue read, longest call | 1,919 | 7 | 4 |
| Grant history read, longest call | 9 | 18 | 13 |
| Loaded-fact confirmation, longest call | 65 | 84 | 88 |
| Direct signed-access check | 103 | 124 | 107 |
| Initial load | 413 | 494 | 470 |
| Initial release | 289 | 312 | 370 |

The cold read is still proportional to the events it has not seen. It happens
before the short access window and finishes inside the unchanged ten-second
operation window in these cases. The joined separate-turn Recall checks include
the actual per-turn preparation and signed call. They took 1,351 / 749 ms at
1,500 / 4,000 events in the first clean run, and 799 / 737 ms in the second.
Both runs stayed inside the unchanged two-second assertion.

`step-timings.json` contains the safe step counts and times. Raw timing samples
are kept only in `baseline-all-steps.log`, `tests2.log` and `tests3.log` outside
the repository.

## Seeded browser checks

The free stand-in crossed the real Memory gateway. It made no paid provider call.
The harness seeded exactly 1,000 expired catalogue checks. The production watcher
renewed the catalogue in 12,617 ms. All 18 projection checkpoints then reached
position 1327; the wait took 115,085 ms. Only the claimed slot's own database was
sampled. No query used the owner or pilot database.

The Memory page saved this synthetic fact: “My saved walking destination is the
synthetic Winter Garden.” Every chat below started a new conversation. Neither the
startup failure nor any other failed turn was resent.

| Width and turn | Result | End-to-end ms | Prepare ms | Load ms | Release ms | Signed access ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1280 px, plain chat | PASS | 28,496 | 3,964 | 841 | 429 | — |
| 1280 px, separate Recall | PASS | 25,857 | 2,199 | 1,207 | 468 | 503 |
| 390 px, plain chat | PASS | 18,098 | 2,194 | 903 | 374 | — |
| 390 px, separate Recall | PASS | 19,378 | 2,040 | 1,062 | 382 | 370 |

Both Recall replies returned the saved fact. Screenshots are `chat-1280.png`,
`recall-1280.png`, `chat-390.png` and `recall-390.png`.

| Live preparation step | Calls | Longest call, ms | Refusals |
| --- | ---: | ---: | ---: |
| Policy history | 32 | 26 | 0 |
| Catalogue history, including first catch-up | 35 | 2,211 | 0 |
| Catalogue history after first catch-up | 34 | 65 | 0 |
| Access history | 555 | 85 | 0 |
| Grant history | 366 | 81 | 0 |
| Supporting fact history | 10 | 30 | 0 |
| Loaded-fact confirmation | 32 | 89 | 0 |
| Initial permissions | 12 | 227 | 0 |
| Initial confirmation | 56 | 89 | 0 |
| Tool preparation | 2 | 647 | 0 |
| Signed access | 2 | 503 | 0 |

During these four seeded turns: Memory refusals **0**, installation reconciliation
failures **0**, dispatcher timeouts **0**. The refusal list is empty. Across the
entire installation, including startup, there was **one** Memory load timeout.
It is not subtracted from the overall qualification verdict. The startup journey
stopped at the uploaded-file reply and did not finish its remaining checks.
It skipped long-chat approval checks, as the default startup journey does.
There was no harness repair or retry.

`result.json` contains the safe counts, timings and projection positions. Raw files
`startup.log`, `focused-journey.log`, `server.log`, `models.log`, `last-error.log`
and `failure.log` were saved outside the repository before teardown. No raw log,
credential file or large capture is committed. Spend: **0 cents**.

## Final gates

PASS: root typecheck, changed-file ESLint, 179 event types, Knip, changelog,
Markdown, the whole-stream read guard at 292, package README checks, public privacy
and secret scan on the source push. No full root suite ran locally.

The first source CI run passed checks and two test shards. Another shard found an
unchanged kubectl local-patch test timing out at its existing ten-second limit.
That exact local test passed in 582 ms. No kubectl code or deadline was changed.
The remaining shard found three scope-fixture expectations for reads starting at
position 1. The updated expectations check the exact saved positions instead.
They retain exact read counts, revocation refusals, zero backend calls and zero
settled cents after revocation. The revocation fixture still injects its change during final confirmation, after
a reservation exists. It now selects that read by its phase as well as its saved
position, because the earlier incremental read uses the same starting position.

The first wider local dispatch run passed 96 of 98 cases. One failed because the
fixture injected revocation before the reservation existed; the zero-cents
assertion caught that mistake and remains unchanged. The other returned an upstream
timeout instead of the expected refusal for an incomplete history. No product code
or deadline was changed for either result. The final focused repeats include both
incomplete and backwards history, as well as every changed scope case.

PASS: all six focused dispatch checks passed twice, in 54.72 and 50.19 seconds.
Each focused run skipped the other 92 cases; those skipped cases are not counted
as passes. The final root typecheck passed again after the fixture changes.
The final-head CI status is recorded in the PR Evidence line.
Independent review is not claimed.
