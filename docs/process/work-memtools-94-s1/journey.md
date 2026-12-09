# Personal Memory tools

Journey on a fresh dev stack: FAIL.

Source `e829f77a6` used one fresh secondary slot 1 install on 9 December 2026.
Remember saved a new fact at 390 px and the Memory screen showed it after reload.
Desktop Remember was blocked before its backend call. The earlier standalone Recall
browser steps failed at both widths. The capability is PARTIAL and the PR stays a draft.
Slot 1 was released with `down.sh --id 1` and its final status was `free`.
The live pilot on slot 2 was untouched. Real-model spend was 0 euro cents.

## Write limits and access checks

PASS: named constants allow ten seconds for Remember preparation, five seconds for
its original write check and final confirmations, and up to one second for database
lock acquisition within that write deadline. They cover the earlier 3,194 ms
preparation median, 6,084 ms maximum, 705 ms signed check, 1,173 ms save and
99–100 ms acquisition. The preparation operation keeps its existing ten-second bound.
The signer, gateway and backend import the same lifetime rule.

Every permission, saved access position, Stop, turn, key, loaded-fact and earlier
caller-deadline check remains. Waiting and saving never renew the original window.
Ordinary writes and other signed Memory passes retain two seconds. The tests refuse
Remember after five seconds and at an earlier caller deadline. No new event or
dependency was added.

## Database lock investigation

PASS: the first controlled-clock reproduction expires an unheld lock acquisition
because its three SQL round trips use 120 ms at 40 ms each. Acquisition includes
obtaining a connection and SQL setup. Setting the same SQL timeout again adds an
unnecessary round trip. The fix omits that repeat when the two timeout values match.
The final real PostgreSQL test requires four acquisition/release queries rather than
five, one idle connection afterwards and no waiting connection request.

PASS: a backend test finishes Recall, then saves Remember through the real proxy,
gateway and server. Recall finishes its database queries and takes no command lock.
Remember makes the only command-lock call. Initial Memory reads also take no
Remember command lock. The failing tests were committed before the fix.

The earlier desktop log cannot identify a lock holder. This install's successful
mobile write measured 0 ms obtaining a connection, 60 ms configuring the SQL wait,
3 ms acquiring the advisory lock and 5 ms setting the callback's different timeout.
Its total acquisition was 71 ms. These measurements show SQL setup taking most of
that acquisition; they do not identify a holder from the earlier failure.

## One fresh install and remaining steps

PASS: slot 1 was free, with no active package in that slot. Load stayed below 8
for 199 seconds before the claim; its highest sample was 6.97. All local tests,
lint and typechecks had finished before the watch began. No heavy local check ran
alongside the journey. Every dev-stack command named slot 1. Only this install's
runtime services were restored to normal priority; builds and tests used nice 10
or lower priority.

FAIL: standard startup passed provider setup and reached website readiness in
61,103 ms. Its browser journey then failed while waiting for the image-upload reply.
The page showed a failed reply. The server logged an initial Memory preparation
refusal with `operation_timed_out`. This was a product failure. Remaining standard
startup checks were NOT RUN, and no passed step was repeated.

The requested Memory flow continued on that same installation. Each member saved
one fact through the Memory form. The standalone desktop Recall reply said that
Recall did not return personal facts. Native history shows the tool helper refusing
because it could not select exactly one published Recall tool. The server logged
`chat.turn_tools: build_failed` for that turn. No desktop backend Recall call ran.

The standalone mobile Recall tool returned one fact and a proof in native history,
but its browser reply failed afterwards. The models process recorded a subsequent
refusal at `access_and_budget`, with reason `budget_append_unavailable`. The browser
waited for Done and failed after 120 seconds. The saved tool result does not make
that failed browser reply pass.

Only the remaining Remember and reload steps then continued in the original chats.
Neither member had attempted Remember yet. Each member received one new Remember
prompt. Its normal prerequisite Recall belonged to that new turn. The failed
standalone Recall prompts were not resubmitted. No product file changed between
these browser invocations, and there was no reinstall.

| Browser step | 1280 px | 390 px |
| --- | --- | --- |
| Finish welcome | PASS | PASS |
| Save the first fact on Memory | PASS | PASS |
| Standalone Recall returns the fact in the browser reply | FAIL | FAIL |
| Standalone Recall has a confirmed native fact result | FAIL | PASS |
| Remember returns a confirmed saved receipt | FAIL | PASS |
| New fact appears after a read-only Memory reload | FAIL | PASS |

Desktop Remember's prerequisite again had no usable published Recall tool. The
server logged `chat.turn_tools: build_failed` for that turn too. The actual Remember
backend write was NOT RUN. Its new fact was absent after reload. The helper's
missing-or-ambiguous-tool refusal remains unchanged; no tool was guessed.

Mobile Remember returned the real saved receipt in native history. The browser
showed the saved confirmation, then Memory showed the new fact after a reload.
No failed or uncertain write was sent again. The overall journey remains FAIL.

## Remember timings on the fresh install

These are actual service measurements for the successful 390 px write. Desktop
write timings are NOT RUN because its prerequisite tool was unavailable.
The earlier Recall within the mobile Remember prompt separately took 1,510 ms to
prepare and 975 ms for signed access; those are not Remember preparation timings.

| Remember operation | 390 px, ms |
| --- | ---: |
| Tool preparation | 1,950 |
| Signed access check | 1,431 |
| Database lock acquisition | 71 |
| Command history | 13 |
| Loaded facts before append | 644 |
| Turn confirmation before append | 169 |
| Append | 183 |
| Save command, including nested work | 1,513 |
| Loaded facts after append | 72 |
| Final turn confirmation | 617 |

The signed check, save command and two post-save checks alone total 3,633 ms,
before transport. Nested lock, history, reference and append steps overlap the
save-command total. The complete Remember browser prompt took 49,261 ms, including
initial Memory loading, its prerequisite Recall and model replies. The separate
Memory reload took 12,548 ms.

## Source checks and evidence

PASS: 106 tests in the changed files; all ten changed cases a second time; four
existing Stop/replacement checks at lock acquisition and append; 28 rights/logging
tests. The final context and PostgreSQL checks also passed after style cleanup.
Deliberately breaking expiry, the earlier caller deadline or the signed limit made
their tests fail. Restoring the redundant SQL setup made its PostgreSQL test fail.
Every guard was restored before the final checks and journey.

PASS: final full typecheck, event catalogue, knip, changelog lint, changed-file ESLint
without warnings, Markdown, README and whole-stream-read checks, and both privacy
scans before the source push. Knip retains its two existing configuration hints.
PASS: every source CI job and `ci-ok` for `e829f77a6`, in
[run 48326231397](https://github.com/elewa-git/opencrane-new/actions/runs/48326231397).
No independent review verdict is claimed.

The ordered commits add failing tests (`f634a864c`, `4d0be193a`) and then fix the
write limits and lock setup (`e829f77a6`). Two fetches found main unchanged, so no
rebase was needed. No rebase remained in progress. The branch retained commits
beyond main before the source push.

Full startup and service logs, four native sessions before and after the remaining
steps, and unabridged browser results were preserved privately before teardown.
Raw files include `startup.log`, `last-error.log`, `server.log`,
`models-live-private.log` and `session-1.jsonl` through `session-4.jsonl`.
Six startup screenshots were also preserved privately. The repository holds only
the small safe timing summary and the masked Memory screenshots below.

- [Safe timing and result summary](write-window-results.json)
- [First fact saved at 1280 px](fix5/saved-1280.png)
- [Failed Recall reply at 1280 px](fix5/recall-failed-1280.png)
- [Unconfirmed Remember prompt at 1280 px](fix5/remember-unconfirmed-1280.png)
- [New fact absent after reload at 1280 px](fix5/memory-after-remember-1280.png)
- [First fact saved at 390 px](fix5/saved-390.png)
- [Failed Recall browser reply at 390 px](fix5/recall-failed-390.png)
- [Remember saved confirmation at 390 px](fix5/remember-390.png)
- [New fact visible after reload at 390 px](fix5/memory-reloaded-390.png)

## Previous initial-read qualification

Journey on a fresh dev stack: FAIL.

Source `c5a1e93c9` was tested on one fresh secondary slot 1 install on 9 December
2026. Saving a fact and Recall passed at 1280 and 390 px. Remember returned an
unconfirmed result at both widths. Neither new fact appeared after a read-only
Memory reload. Slot 1 is released and reports `free`. The live pilot on slot 2
was untouched. Real-model spend was 0 euro cents.

## Cause of the initial read refusal

PASS: this was an existing limit on initial Memory reads, rather than a change
introduced by the previous Remember fix. The initial delivery, initial access,
Memory-rights and loaded-fact files have identical Git contents before and after
that fix. The failed initial read also happened before Remember could run.

The earlier slow-read tests delayed only access-stream positions. The new test
also delays global and turn positions. Its clock charges 150 ms per position read
and charges overlapping reads once. The original two-second read check refuses
release after 3,150 ms with selected facts and 3,000 ms with an empty initial block.
Both failures report `operation_timed_out`, matching the earlier live refusal.

Keeping every check and allowing five seconds for initial Memory reads completes
those cases in 8,250 and 5,100 ms. Two groups of checks need 2,100 and 2,850 ms.
The selected-fact case still makes 144 position reads and ten confirmations.
Each of those confirmations takes 450 ms in the controlled-clock test.

The fix uses named constants. Only initial Memory read checks allow five seconds.
Each initial operation keeps its ten-second deadline. Memory appends, ordinary
write checks and signed tool passes keep two seconds. Earlier caller deadlines,
current permissions, saved access positions, Stop, turn activity, keys and loaded
facts remain checked. The failing reproductions were committed before the fix.

## Timings measured in tests

The database-delay test adds an actual 80 ms PostgreSQL wait before each Memory
query. It makes nine such queries during prepare, two during load and none during
release. These are measured service times, separate from the controlled-clock
position-read test above.

| Test condition | Prepare, ms | Load, ms | Release, ms |
| --- | ---: | ---: | ---: |
| No added database wait | 1,316 | 541 | 500 |
| 80 ms before each Memory database query | 1,990 | 686 | 463 |

PASS: all seven new tests passed twice. The broader Memory run passed 167 tests.
Disabling the initial-read expiry, ordinary-write and earlier-caller deadline guards
made all three guard tests fail. Every guard was restored before final verification.
An early measurement probe failed because it wrapped the same spy twice; that
probe was corrected before the final tests. Its failed log is retained privately.

## Previous fresh-stack journey

PASS: slot 1 was free, with no active package in that slot. The one-minute load
stayed below 8 for 202 seconds before the claim. The highest sample was 7.03.
All local tests, builds and lint had finished before that window. No heavy local
check ran alongside the journey. Every dev-stack command named slot 1.

Startup reached its final replay checks after completing the standard browser,
chat, upload, live-view, spending and sign-in assertions. The website became ready
in 71,613 ms. The startup command then failed because its harness stopped
`members --verify` at 60 seconds while it was still processing saved events.
Startup and service logs were copied before teardown.

The Memory flow continued on that same install. Each width had one Remember
attempt. After the desktop failure, the remaining mobile steps used the other
member. The failed desktop command was not sent again. Native history at each
width contains two confirmed Recall results, each with one fact, followed by an
unconfirmed Remember result. The stand-in's final text referred to Recall; native
history identifies Remember as the failed tool.

| Browser step | 1280 px | 390 px |
| --- | --- | --- |
| Finish welcome | PASS | PASS |
| Save a fact on Memory | PASS | PASS |
| Recall returns it in the reply and native tool result | PASS | PASS |
| Remember returns a confirmed saved receipt | FAIL | FAIL |
| New fact appears after a read-only Memory reload | FAIL | FAIL |

After the Memory flow, only the remaining startup checks ran again on the same
install. The continuation allowed one second per saved event plus 30 seconds,
using 641 saved events and the observed replay-handler maximum of 780 ms.
Its wait was 671 seconds. Members verification completed in 37,230 ms;
catalogue verification completed in 65,334 ms, exceeding the old 60-second wait.
The final loopback page assertion passed. The original startup-command failure
is retained. There was no reinstall or product change during this continuation.

## Timings measured on the fresh install

A live snapshot during startup captured 14 complete initial loads and releases,
with no initial Memory refusal in that snapshot. The requested Memory prompts
also progressed through initial loading into their actual tool calls.

| Initial Memory operation | Samples | Median, ms | Maximum, ms |
| --- | ---: | ---: | ---: |
| Prepare | 14 | 3,194 | 6,084 |
| Load | 14 | 1,456 | 3,306 |
| Release | 14 | 790 | 1,258 |
| Logged final access confirmation | 196 | 17 | 387 |

The desktop Remember turn separately measured prepare at 3,915 ms, load at
1,745 ms and release at 640 ms. Its logged final confirmations took 9–78 ms.
The corresponding mobile release took 1,004 ms. Per-prompt initial timing coverage
is partial because the standard log copier retained only service-log tails.

## Previous Remember failures

Desktop Remember stopped inside the write-lock call after 100 ms, before the
locked callback began. That call has a 100 ms acquisition limit. The safe logger
reported `unexpected_error`; it did not retain the underlying database error.
The boundary and duration suggest acquisition expiry, but do not prove which
wait consumed it. There was no append call.

Mobile Remember acquired the lock and reached append. The next loaded-fact check
immediately refused with `operation_timed_out` in the original signed window.
An append timing records the call returning, rather than proof that the write
was saved. The separate Memory reload found the fact absent.

| Remember operation | 1280 px, ms | 390 px, ms |
| --- | ---: | ---: |
| Signed access check | 705 | 663 |
| Database lock acquisition | 100, refused | 99 |
| Command history | NOT REACHED | 12 |
| Loaded facts before append | NOT REACHED | 327 |
| Turn confirmation before append | NOT REACHED | 276 |
| Append call | NOT REACHED | 129 |
| Save command, including nested work | 351, refused | 1,066 |
| Loaded facts after append | NOT REACHED | 0, refused |

Nested steps overlap the save-command total. Transport and other work also
consume the signed window. These write failures were not changed in this round.
The initial-read fix passed Recall at both widths, but the capability remains
unfinished. Further write-path rework and fresh qualification need an owner
decision under the one-install and four-rework limits.

## Previous source checks and retained evidence

PASS: full typecheck, event catalogue, knip, changelog lint, ESLint on all nine
changed code files, Markdown lint, README checks and whole-stream-read limits.
ESLint reported no warnings. Knip retained its two existing configuration hints.
PASS: both public-privacy scans before the source push.
PASS: every source CI job and `ci-ok` for `c5a1e93c9` in
[run 48301406487](https://github.com/elewa-git/opencrane-new/actions/runs/48301406487).
These are this task's own checks; no independent review verdict is claimed.

Service-log coverage is PARTIAL. The reused log copier retained only the final
100 lines of each service log. Earlier live snapshots and 45 fixed-stage records
were recovered from measurements captured before teardown. Complete native
histories, startup failures and the remaining replay logs stay privately on the
box. Raw files include `startup.log`, `last-error.log`, `server.log`,
`live-captured-observations.json`, `failed-remember-native.jsonl`,
`failed-remember-native-390.jsonl`, `replay-members.log` and
`replay-mcp-catalogue.log`. The private copier now keeps complete sanitised logs.
The missing history was not replaced by another install.

The 21 screenshots generated in other receipt folders were preserved privately,
then their repository folders were restored. Only safe summaries and the masked
Memory screenshots below are added here.

- [Small result summary](fresh-results.json)
- [Test and live timing summary](fresh-timings.json)
- [Saved fact at 1280 px](fresh/saved-1280.png)
- [Recall at 1280 px](fresh/recall-1280.png)
- [Unconfirmed Remember at 1280 px](fresh/remember-unconfirmed-1280.png)
- [New fact absent after reload at 1280 px](fresh/memory-after-remember-1280.png)
- [Saved fact at 390 px](fresh/saved-390.png)
- [Recall at 390 px](fresh/recall-390.png)
- [Unconfirmed Remember at 390 px](fresh/remember-unconfirmed-390.png)
- [New fact absent after reload at 390 px](fresh/memory-after-remember-390.png)

## Earlier evidence

## Fresh-stack journey run 5

FAIL: after about 51 minutes waiting for an unused secondary slot and a quiet
load window, slot 1 stayed free and the one-minute load stayed below 8 for over
three minutes. No tests, builds or lint ran before the journey. No heavy local
checks ran alongside it.

The fresh startup passed provider setup and website readiness, then its standard
browser chat check timed out. A same-stack retry of `journey.sh --id 1` also
failed: the browser saw `net::ERR_ABORTED` and waited 120 seconds for the chat
reply caret. Service status was healthy afterwards. Startup and service logs were
sanitised and copied privately before teardown.

The acceptance flow then used real SSO and the free stand-in. Welcome was complete
at 1280 px, and the Memory screen saved “My saved walking destination is Silver
Birch Park.” with outcome `saved`. The next browser prompt asked the assistant to
use Recall for that fact. The server recorded `memory.initial_refused` at `release`
with reason `operation_timed_out`; no Recall result appeared. This was a service
failure, not a browser-script mismatch. No Recall prompt was sent again.

| Browser step | 1280 px | 390 px |
| --- | --- | --- |
| Finish welcome | PASS | NOT RUN |
| Save a fact on Memory | PASS | NOT RUN |
| Recall returns the saved fact | FAIL | NOT RUN |
| Remember saves a new fact | NOT RUN | NOT RUN |
| New fact appears after Memory reload | NOT RUN | NOT RUN |

A harness syntax error was caught before opening the browser and fixed on the same
stack. It made no browser request. The corrected acceptance run failed at desktop
Recall. It did not attempt Remember or the mobile steps. The stand-in was configured;
it could not drive the tool call after the initial Memory refusal. Real-model spend
was 0 euro cents.

- [Workspace loading after welcome at 1280 px](run5/welcome-1280.png)
- [Memory fact form at 1280 px](run5/memory-form-1280.png)
- [Fact saved on Memory at 1280 px](run5/memory-saved-1280.png)
- [Small result summary](run5-results.json)

Sanitised startup and service logs, including `failure.log`, `last-error.log` and
`server.log`, remain in the private task receipt. Slot 1 was released with
`down.sh --id 1` and reports `free`. Slot 2 was not touched.

## Fresh-stack journey run 4

PASS: slot 1 was free and no package was active in that slot. The one-minute
load stayed below 8 for 198 seconds before the claim. The highest sample in that
window was 7.95. Earlier load spikes reset the window. No tests, lint or builds
ran locally during the wait. The required privacy scans completed before the
source push. No heavy checks ran alongside this journey.

PASS: startup completed the standard browser, upload, live-view, budget, sign-in
and replay checks. Status reported every service running and each health check
healthy. The 21 standard screenshots written in other receipt folders were copied
privately, then those repository changes were restored.

| Browser step | 1280 px | 390 px |
| --- | --- | --- |
| Finish welcome | PASS | PASS |
| Save a fact on Memory | PASS | PASS |
| Recall returns that fact in the reply and native history | PASS | PASS |
| Remember returns a confirmed saved receipt | FAIL | FAIL |
| New fact visible after a read-only Memory reload | PASS | FAIL |

The remaining 390 px steps used the other member on the same install after the
1280 px failure. No failed command was sent again. Each width had one Remember
attempt. Native history at each width confirms two successful Recall calls followed
by one unconfirmed Remember call. No source changed during the journey. The free stand-in drove the actual
tool calls. There was no real-model call.

## The measured failure

The stand-in’s final sentence referred to Recall. Native history shows that both
Recall calls succeeded and that Remember was the unconfirmed tool.

Remember's final confirmation used up the original signed window. At 1280 px,
the fact was saved before the final turn check timed out. At 390 px, the append
call returned and the next loaded-fact check timed out immediately. The Memory
reload showed that the second fact was absent. An append timing records when the
call returned; the Memory reload supplies the separate persistence result.

All timings below are real service measurements from the fresh stack. Nested
steps overlap with the save-command total.

| Remember operation | 1280 px, ms | 390 px, ms |
| --- | ---: | ---: |
| Signed access check | 600 | 651 |
| Database lock wait | 8 | 62 |
| Command history | 13 | 22 |
| Loaded facts before append | 128 | 203 |
| Turn confirmation before append | 435 | 476 |
| Append call | 191 | 96 |
| Save command, including its nested work | 1,085 | 1,173 |
| Loaded facts after append | 38 | 0, refused |
| Final turn confirmation | 79, refused | NOT RUN |

The refused operations logged `operation_timed_out`. These measurements identify
the final confirmation as the failure. The short lock waits and command-history
reads completed. The earlier policy-history reuse was insufficient.

## Later source fix and checks

PASS: a new regression first saves the fact through the real proxy, gateway and
Memory server. The Memory screen API then finds it, but the original code returns
an unconfirmed result. The controlled clock models the measured admission and
full-access costs without sleeping or changing a deadline. The failing test was
committed first in `21f97f517`.

Remember had five full access confirmations after its initial signed check:
two around each chat read and one at append. It now reads later chat changes before one final full
access check, and keeps the append check. The initial signed check supplies the
earlier decision.
Every final check still verifies current permissions, turn activity, Stop, saved
access positions and the original deadline. Loaded-fact checks remain before it.
Correct and Forget retain their existing checks before and after the chat read.
No retry, longer timeout or renewed write window was added.

PASS: the new post-save regression returns the saved receipt after this change.
A new case withholds the receipt when Stop is saved after append. Disabling the
final access check made that case fail by returning a saved receipt. The guard
was restored before the final checks. Earlier policy-change and expiry guard
checks also failed when their guards were disabled, then passed after restoration.

The first final-code run passed 60 of 61 tests. Its existing real-clock Remember
case failed while other local checks were running. That case then passed in an
isolated run with unchanged assertions and deadlines. Signed access took 158 ms,
the save command took 321 ms and the final turn check took 76 ms. The failed run
is retained. The first typecheck command was terminated during its final dev-stack
stage without reporting a type error. A separate full run follows it.

The PR Evidence gives the source check results. Run 5 used the final source, but
the desktop Recall step failed on an initial Memory timeout before Remember.
Mobile qualification is NOT RUN. No independent review verdict is claimed.

The initial source CI failed in the unchanged routine hand-off test, before its
initial dispatch could complete. Its computer-start append was unavailable.
The focused local test passed. This is retained as a failed CI run, rather than
claimed as a fixed routine defect. The PR Evidence reports CI for the final head.

## Screenshots and retained evidence

- [Memory screen fact at 1280 px](run4-saved-1280.png)
- [Recall at 1280 px](run4-recall-1280.png)
- [Unconfirmed Remember at 1280 px](run4-remember-unconfirmed-1280.png)
- [New fact present after reload at 1280 px](run4-memory-after-timeout-1280.png)
- [Memory screen fact at 390 px](run4-saved-390.png)
- [Recall at 390 px](run4-recall-390.png)
- [Unconfirmed Remember at 390 px](run4-remember-unconfirmed-390.png)
- [New fact absent after reload at 390 px](run4-memory-after-timeout-390.png)

Startup and sanitised service logs, both native histories, browser results and
read-only reload results were copied privately before `down.sh --id 1`.
Raw files include `startup.log`, `server.log`, `failed-remember-native.jsonl`,
`failed-remember-native-390.jsonl`, `readback.json` and `readback-390.json`.
The native-history collector initially reached another computer with no session
folder after saving the requested 1280 px history. It was corrected to skip
absent folders and stop after finding the requested history. Only read-only
collection ran again on the same install. The correction did not resubmit a tool
command or reinstall the stack.

## Earlier journeys

## Fresh-stack journey run 3

FAIL. One fresh install was run on secondary slot 1. The slot was free and the
one-minute load stayed below 8 for 197 seconds before the claim. No heavy local
checks ran during that wait or the journey. The live pilot on slot 2 was untouched.
All dev-stack commands named slot 1, including teardown. Its final status was `free`.
The free stand-in drove the actual tool calls. Real-model spend: 0 euro cents.

PASS: startup completed the standard browser, live-view, budget, sign-in and replay
checks. At 390 px the first token arrived in 16,587 ms and the reply completed in
20,156 ms. At 1280 px those times were 12,543 ms and 14,850 ms. Both live-view checks
also completed. The 21 screenshots that the standard journey generated in other
receipt folders were preserved privately and those repository changes were restored.

PASS at 1280 px: the Memory screen saved a personal fact. Recall returned it in the
assistant's reply. Remember then made a second Recall call, which also returned
confirmed facts. Native history confirms the sequence below.

| Call | Preparation | Execution |
| --- | --- | --- |
| Recall used in the first reply | 200 in 401 ms | 200 in 855 ms |
| Recall before Remember | 200 in 762 ms | 200 in 997 ms |
| Remember | 200 in 1,391 ms | 403 in 1,827 ms |

FAIL at 1280 px: Remember returned an unconfirmed tool result. Its execution logged
`memory.tool_refused`, stage `execute`, reason `operation_timed_out`. The stand-in's
final reply said "Recall did not return personal facts", but the native history and
HTTP results show that the failed call was Remember itself. A separate read-only
Memory reload returned HTTP 200 and confirmed that the new fact was absent.
No further model prompts were sent. The 390 px Memory steps remain NOT RUN.

This run identifies the refused operation and timeout reason. It does not identify
which read timed out inside Remember. Further product rework and another fresh
qualification need an owner decision: this task used its one fresh journey and
second rework round. The PR remains a draft and this capability is not done.

- [Fact saved through the Memory screen](run3-saved-1280.png)
- [Recall reply containing the saved fact](run3-recall-1280.png)
- [Unconfirmed Remember reply](run3-remember-unconfirmed-1280.png)
- [New fact absent after a read-only reload](run3-memory-after-timeout-1280.png)

Startup and sanitised service logs were preserved before teardown. Raw logs and
native histories stay outside the repository. They include `startup.log`, `server.log`,
`browser.log`, `failed-remember-native.jsonl` and `memory-http-summary.json`.

## Changes and checks in fix round 2

PASS: tests first reproduced missing MCP refusal logs. Preparation and execution
now log only fixed stages and reasons. Unknown errors do not expose raw text.
Tests cover private error text, attached credentials and wrapped errors.
Conflicting and unavailable evidence appends have separate fixed reason codes.

PASS: the backend regression completes one Recall turn, starts the next turn in
the same chat and saves a reasoning report during Recall's final database query.
The old ordering returned preparation HTTP 200 followed by execution HTTP 403.
The new ordering reads later chat changes after that query and uses the updated event number.
It still refuses changed Memory records, ended turns, Stop, lost access and expiry.
There is no retry or longer timeout. The old live run had no lower-level log, so it
cannot prove which refusal happened then.

PASS: restoring the old read order made the new test fail with
`Memory evidence conflict`. Disabling the Stop guard made its refusal test fail
because execution returned HTTP 200. Both changes were restored before the final
checks and journey.

PASS: all 18 changed tests passed twice. All 10 focused checks passed twice after
style cleanup. The broader backend run passed 30 of 31 tests. Its one failure was
in fixture startup, before Recall ran; that unchanged test passed on a serial rerun.
PASS: full typecheck, event catalogue, knip, changelog lint, ESLint on changed code,
Markdown lint, README checks and whole-stream read limits. Knip reported its two
existing configuration hints. Checks and builds used nice 10 or lower priority.
Only this stack's runtime workers were given normal runtime priority.

PASS: all source CI jobs and `ci-ok` on `797572225`, in
[run 48233972744](https://github.com/elewa-git/opencrane-new/actions/runs/48233972744).
The receipt commit has its own CI result on the PR. No independent review verdict
is claimed here.

## Earlier source and journeys

Run 2 source commit: `7a8591ee4` (rebased onto `890bf852f`, which includes
`c3edef4ef`).
The Memory write fix is in `4cee0978563eb06f7b4eb2387bb1acd531b2def6`.
The fresh stack started on slot 1 and was released after the failed Memory step.
Slot 2 is the live pilot and was untouched. Real model spend: 0 euro cents.

## Why Remember did not confirm

FAIL before the fix: the browser saved a fact and Recall returned it at 1280 px.
Remember then returned an uncertain tool result. The assistant correctly said that
the save was not confirmed. Reading the saved events found no agent-written fact.

The signed pass and loaded-fact checks had succeeded. The diagnostic captured a
timeout in `requireRecordedGrants` during the check immediately before saving.
Remember was reading the same grant history again inside its original two-second
access check. Reading the chat and saved facts before admission had fixed an
earlier failure, but had left these repeated grant reads in place.

Remember keeps one history reader for the same original access check. Saved
events at that position cannot change, so they can be reused. Correct and Forget
keep their existing separate reads at each confirmation. Every confirmation still
checks live
permissions, current turn activity, loaded facts, watched stream positions and
the original deadline. Separate commands and separate access checks get separate
readers. No access rule, retry, sleep or timeout was changed.

PASS: the regression fails on the old code because the write-grant history is read
twice. The fixed path reads that history once and saves through the real proxy,
gateway and Memory server. Its saved fact is visible through the Memory screen API.

PASS: removing and restoring a write grant immediately before the append refuses
the write. Deliberately disabling grant-position checks allowed the forbidden save
and made the new test fail. The guard was restored before the passing checks.

## Fresh-stack journey run 2

FAIL on 9 December 2026. The stack was fresh and used slot 1. Startup completed,
the standard browser journey completed welcome through
`completePersonalWelcome()` and `approvePersona()`, and the first replies at both
widths arrived in 10 to 22 seconds. The free stand-in was used; spend was zero cents.

PASS at 1280 px: the Memory screen saved “My saved walking destination is Silver
Birch Park.” The command returned HTTP 200 with `outcome: saved`, and the fact was
visible after opening Memory again. A separate Recall request returned that exact
fact in the assistant reply.

FAIL at 1280 px: Remember did not save “I prefer a quiet table by the window.”
The Remember prompt first asked the Memory MCP route to run Recall. The service
recorded two HTTP 403 responses from `POST /mcp/memory/server`; preparation calls
returned HTTP 200. The assistant replied “Recall did not return personal facts.”
The saved fact was still present, but the new fact was absent from Memory after a
reload. No more Memory prompts were sent after this product failure. The 390 px
Memory steps were not run.

The precise observed cause is that the Recall call made as Remember's prerequisite
was refused with HTTP 403, so the stand-in received no usable Recall result and
stopped before it could call Remember. The server log does not include the refusal
body, so it does not show the lower-level refusal reason. Sanitised service logs
were copied to the task receipt outside the repository before teardown.

- [Startup chat at 390 px](startup-390.png)
- [Startup chat at 1280 px](startup-1280.png)
- [Saved fact on Memory after reload](memory-persisted-1280.png)
- [Recall reply with the saved fact](recall-inspect-1280.png)
- [Remember fact absent from Memory after reload](remember-result-1280.png)

Every dev-stack command named slot 1. The stack was released with `down.sh --id 1`.
Slot 2 was not used. Browser Correct, Forget, grant removal, and the remaining
390 px Memory steps were NOT RUN.

## Local checks

PASS in the earlier broad run: 132 tests in five Memory backend/access files.
They cover Recall, Remember,
Correct, Forget, another member's scope, removed grants, Stop, replacement
computers, delayed database writes and withheld receipts. The final eight-test
personal Memory file passed twice. Its successful save uses the real clock.

PASS: the four new Memory infrastructure tests and the existing CI selection
guard passed twice. Six demo-helper tests and the real Docker-context test passed
twice. The context test checks the recursive runtime imports and refuses a missing
Memory stand-in module. It checks real Docker build inputs without building the
application image.

PASS: all 40 bootstrap tests passed twice. They require all four Memory tools to
be reviewed, allowed and priced at zero cents. The three shared-child credential
tests passed twice after the early refusal fix. Restoring the old ordering made
the new test fail: private preparation passes were signed for a shared side chat.

PASS: full repository typecheck before the Memory change; models, server and
dev-stack typechecks repeated after the relevant fixes. Event catalogue,
whole-stream read limits, knip, changelog lint, Markdown lint and README checks
passed. Knip has two existing configuration hints. Changed product and API test
code passed ESLint. Infrastructure files are outside the repository's existing
ESLint scope; their Node tests and TypeScript checks passed.

Earlier CI: PASS on source commit `e6eba7cbe`. All four test shards, both fixture jobs,
the complete checks job and `ci-ok` passed in
[run 48124119949](https://github.com/elewa-git/opencrane-new/actions/runs/48124119949).
That run predates the rebase and this journey. It does not cover the current head.
No independent review verdict is claimed here. Earlier tests, lint, typechecks
and builds ran at nice 10 or lower priority. Only source services ran at normal
runtime priority.

## CI fixes

The workflow now lists the three new Memory test files. The existing CI guard
first failed with those three missing files, then passed after the command was fixed.

The Docker context omitted `memory-tool-model.ts`. The stronger context test
first failed at that missing file. The explicit allow-list entry fixes the import.
The demo test also expected an older error sentence. It now checks the shared
helper's exact message. Missing and ambiguous tool lists still have to refuse.

The shared-child fixture did not answer the new Remember preparation request.
The corrected fixture checks the signed preparation request and the final call's
matching preparation id. This exposed an ordering error: shared side chats could
prepare a private Memory call before being refused. The existing shared-tool
refusal now runs before private Memory history or credentials are prepared.
The refusal, no-spending and no-forwarded-call assertions remain in place.

The first cache covered every Memory operation. CI found one regression: a
staged correction still refused member removal, but returned the wrong refusal
before a later dependency error. The unchanged test reproduced that failure.
Reusing only grants restored the correction test, but one repeated Remember test
still returned an unconfirmed result. The final change limits history reuse to
Remember. Correct and Forget keep their existing reads and refusal ordering.

PASS on the final source: the eight personal Memory tests passed twice, including
the real-clock Remember save. The unchanged staged-correction test passed twice.
One earlier verification attempt failed in fixture authentication before reaching
the correction assertion; it is not counted as a pass. No assertion or deadline
was loosened. The final runs were serial.

## Earlier failures and harness retries

FAIL: the standard journey on the reproduction stack timed out waiting for a
generic chat reply. Its startup and service logs were saved before teardown.
This was separate from the focused Memory steps. Browser Recall then passed,
and Remember exposed the repeated grant-history read described above.

The log collector initially stopped because the sanitiser refused structured
OpenFGA data. The collector was fixed to withhold that log and retain the other
safe logs, matching the existing daily launcher. Collection and the remaining
steps continued on the same install. There was no reinstall for that harness error.

FAIL: the first install after the grant-history fix reached the budget editor
but did not load its form. The focused Memory browser saved a fact, then Recall
was refused. Bootstrap fixture tests were running at the same time. They may have
slowed Recall. That cause is not proved. Remember and the second width were
NOT RUN on that install. Its logs were copied before teardown. These failures are
kept separate from the final qualification.

An earlier plan proposed deferring the broad CORE journey with
`APPROVAL_JOURNEY_ONLY=1`; that plan was not used for run 2. Startup ran the standard
CORE journey, including sign-in, membership, computer, model-grant, welcome, chat,
upload, audit and budget steps. Those startup steps passed. The Memory failure above
is the only product failure found in run 2.

The earlier run did not claim a stack. Run 2 released its claimed stack after
copying screenshots and sanitised service logs.
Raw logs and native histories stay outside the repository. They include
`startup.log`, `last-error.log`, `server.log` and native conversation histories.
Earlier failed installs also exposed missing Memory routing, a model transport
that cut off preparation and full saved-fact reads during the short write check.
Those failures remain FAIL; they do not qualify the current product commit.

- [Earlier Recall at 1280 px](earlier-recall-1280.png).
- [Earlier unconfirmed Remember at 1280 px](earlier-remember-refusal-1280.png).

Browser Correct/Forget and browser grant removal: NOT RUN. Backend tests cover
those operations. Real-model judgement and a packaged live install: NOT RUN.
The free stand-in drives the real tool transport and uses actual returned facts
and saved receipts.
