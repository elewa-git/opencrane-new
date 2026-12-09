# Personal Memory tools

Journey on a fresh dev stack: FAIL.

Run 3 on 9 December 2026 used product commit `7975722251efecc7007f2c3c88e87e0d8eeeae8a`.
The prerequisite Recall now passes. Remember's own write still times out and does not
save the new fact. The 390 px Memory steps are NOT RUN.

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
