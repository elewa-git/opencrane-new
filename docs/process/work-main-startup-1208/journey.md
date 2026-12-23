# Fresh development stack startup

Journey verdict: **PASS**. Two consecutive fresh secondary startups passed their
complete built-in journeys at 390 px and 1280 px, including PNG replies after
PDF and text-file replies in the same chat. The earlier failed attempts remain
recorded below. Final-head CI is reported separately on the pull request.

## Scope and starting point

Date: 8 December 2026. Initial source: `e0dd5f53f` on `origin/main`.
The task is to measure the first chat on one fresh secondary stack, fix the
measured cause, and pass the built-in journey on two consecutive fresh starts.
The browser checks must cover 1280 px and 390 px. The free model stand-in is used.

Slot 2 is the live pilot and is excluded. No owner or pilot command was run.
The slot wait began at 16:44 UTC. Slot 1 must be free and the one-minute load
must stay below 8 for three minutes before a claim. The wait is limited to two
hours. The original measurement work had a three-hour limit ending at 19:42 UTC.
The later Memory repair has its own limit, recorded below.

## Measured baseline

Claimed slot 1 at 17:11 UTC after it was free and load stayed below 8 for more
than three minutes. Ran `up.sh --fresh --id 1` with the existing Zitadel
credential referenced by file path. A private observer recorded times without
changing waits or collecting chat text. No test or lint batch ran alongside it.

The full built-in journey passed. Website readiness took 46,805 ms. Chat, Stop,
uploads, live view, spending refusals, history, sign-out, token exposure, replay
and listener checks passed. Startup reported `Stack ready` by 17:34 UTC.
Load rose from about 5 at startup to about 38 during the later checks.

| Measurement | Result |
| --- | --- |
| First send | 17:16:27.339 UTC |
| Member computer Pod Ready | 17:16:07 UTC; 20.339 seconds before send |
| Wait for computer readiness after send | None; it was already Ready |
| Computer image | Already present before startup; Pod events confirm the cached image |
| First text at 390 px | 19,922 ms after send |
| Visible streaming caret at 390 px | 20,397 ms after send |
| First text at 1280 px | 25,700 ms after send |
| Visible streaming caret at 1280 px | 26,149 ms after send |

The image digest and original times are in [baseline.json](baseline.json).
The image was not pulled for these computer Pods. No image import was needed.

## Cause and change

The measured delay was in server checks and assistant reply setup after the
computer was Ready. The first turn took about nine seconds from send to turn
start, then about eleven more seconds to the browser's first text. The ordinary
30-second browser action limit left little room for this work. The earlier saved
failure logs show text about 31 seconds after conversation creation.

This fresh baseline did not reproduce the timeout. It does show that the reply
itself is slow even with a Ready computer and a cached image. The repair gives
each wait for first streamed text its own 120-second deadline. This is a reply
deadline change, justified by the measured reply times. It adds no retry or sleep.
Stop, saved-text equality, reload and completion assertions keep their checks.

The first reply reached turn completion at 17:16:49.227 UTC. The first-turn
server, computer projection, conversation projection and dispatcher logs contain
120 records in total. Every recorded handler attempt is 1, with no warning or
error record. They show memory checks, spending reservation, dispatch, text and
completion in order. This shows progress without a recorded retry; it does not
prove the cause of the older failures.

The prune script is not the cause of this measured delay. It keeps images named
by live SandboxTemplates and Sandboxes, and images used by containers. It has
no separate keep entry for the repository's dev computer image. It was not changed.

## Code path checks

- The core journey already waits for the joined member's computer projection
  to report Ready before sending the browser chat.
- The node image inventory at 16:46 UTC contained the computer image named by
  `apps/computer/sandbox-template.json`:
  `sha256:e171cec07e1533aa7fc9ea8d88ffd96f9d5c3e5cfa1fa6ff3fbacd61f3cf9def`.

Raw observations and 17 sanitised service logs were saved before any teardown.
They stay outside the repository: `slot-wait.jsonl`, `node-images-before.json`,
`browser-times.jsonl`, `pod-times.jsonl`, `baseline-up.log` and the service logs.
No log was withheld by the sanitiser.

## Required live evidence

### First attempt after the reply deadline change

Source: `041845a52`. Started another `up.sh --fresh --id 1` in the same owned
slot. Bootstrap and provider setup passed. Website readiness took 73,488 ms.
The attempt failed before chat, during welcome setup. Its final error named
logout rather than the earlier failed step.

The harness ran sign-out qualification from its failure cleanup. That sign-out
check failed and replaced the original exception. The original selector was not
saved, so the cause of the welcome failure remains unproved. Saved all 18
sanitised service logs before changing or removing anything.

Added a failing test that throws an original journey error and makes the logout
check fail. Committed it before changing cleanup. Cleanup now closes the browser
directly on failure. Successful journeys still run every sign-out check.

Continued on the same install. Read the saved four-step survey and its unapproved
persona. At 18:05 UTC, the remaining saved-persona link, edit, approval and welcome
completion passed through the normal browser controls. No survey answers were
rewritten and no reinstall occurred.

### Same-install continuation

Ran `journey.sh --id 1` on that same install with source `f61b15fbc`.
The usual sign-in and readiness prerequisites ran again; saved business data
was retained. The welcome was already complete, so the core continued into chat.
The 390 px plain reply, Stop, PDF reply and text-file reply passed. The PNG reply
failed before 1280 px qualification. The browser showed **Reply failed**.

The cleanup correction kept the actual failure: the upload check waited for
**Done** for 120 seconds. The server logged `memory_context_unavailable` at stage
`load`. It had saved the Memory `loaded` record 324 ms earlier. File delivery
preceded the message, and the computer was Ready. A longer text wait cannot
repair this refusal. The exact failed Memory check remains unproved; no access
or Memory guard was changed.

Saved all 18 sanitised service logs before teardown. The small
[result](memory-refusal.json) records the times without conversation text or
credentials. The [failure screenshot](upload-memory-failure-390.png) shows the
synthetic PNG and the failed reply. Raw detail stays outside the repository in
`same-install-remainder.log`, `failed-turn-timeline.json`, `computer.log` and the
service logs.

The two earlier source review passes are exhausted. On 8 December the owner
authorised this repair: "If your tests can prove it, turn it on. This
defensiveness is too much." This repair keeps the earlier review count and
does not claim a further independent review. No refusal is hidden with a
repeated message or a longer timeout.

This failed attempt does not count towards the two consecutive fresh passes.

| Check | Verdict | Evidence |
| --- | --- | --- |
| Fresh baseline: send to computer Pod Ready | PASS | Ready 20.339 seconds before send |
| Fresh baseline: image pull or existing image | PASS | Pod events say already present |
| Fresh baseline: send to first reply | PASS | 19,922 ms at 390 px; 25,700 ms at 1280 px |
| First post-fix fresh attempt, `041845a52` | FAIL | Welcome failure hidden by logout cleanup |
| Same-install continuation, `f61b15fbc` | FAIL | PNG reply refused during personal Memory load |
| First required consecutive fresh pass | PASS | Full built-in journey on `7ee5eac8d`; both widths and PNG replies |
| Second required consecutive fresh pass | PASS | Full built-in journey on `81f9dfd26`; same product and journey code |
| Claimed stack cleanup | PASS | `down.sh --id 1` completed; slot released |

## Source checks

- PASS: installed the locked npm dependencies under `nice -n 10`.
- PASS: fetched the existing pinned gateway and NATS tools.
- PASS: checked the private measurement scripts' JavaScript syntax.
- PASS: the 35-second first-text test failed first with `First chat text deadline`.
  The missing-text test passed. Committed the failing regression before the fix.
- PASS: both focused tests passed twice after the fix, using a controlled clock.
- PASS: the cleanup regression failed first because the logout error replaced
  the original error. All four focused tests then passed twice after the fix.
- PASS: event catalogue, knip, changelog lint and Markdown lint.
- PASS: explicit changed-file ESLint, with no warnings. The normal command
  excludes `infra`, so the explicit command uses `--no-ignore` and the development
  stack TypeScript project without changing repository rules.
- PASS: full workspace typecheck before the cleanup change, followed by the final
  development stack typecheck after it.
- The repository ESLint configuration excludes `infra`. The explicit typed check
  passes the four files containing the new and changed functions. Opting the old
  `journey.ts` file into those rules reports nine existing findings outside the
  changed import and cleanup call; they remain outside this repair.
- CI status is reported by the pull request checks.

## Memory repair

The repair started at 19:03 UTC on 8 December. Its limit is 22:34 UTC.
Fetching `origin` confirmed that `e0dd5f53f` was still current and already an
ancestor of the branch. No rebase was needed.

The regression uses real NATS, PostgreSQL and permission-service fixtures.
It completes a plain turn, a PDF reply and a text-file reply in one personal
chat, then uploads and delivers a PNG. It saves an unchanged Memory catalogue
check immediately after the PNG turn's Memory loaded record. That final turn
returned `memory_context_unavailable`, although its saved state was loaded.
The failing regression was committed before the product change.

The exact reproduced check is `initialMemoryAccess.confirm()`: it rejected the
newer `mcp-memory` position. A catalogue renewal had not changed who could read
Memory. The saved historical worker logs show a catalogue check near the refusal,
but lack its append time; they cannot prove that event's exact historical order.

Preparation, loading and final delivery now use one shared catalogue check.
It applies the existing tool-policy rules and requires the same saved policy
revision, a valid catalogue digest and current published evidence. Its cached
policy state reads only events after its previous position. A failed catalogue
check changes the policy revision, so a later successful check cannot restore
an older access decision. Membership, grants, turn state, saved facts, keys and
the original access deadlines remain checked.

PASS: the focused renewal tests cover preparation, loading, final delivery,
failed checks, expired evidence, wrong digests, unpublication, grant revocation
and member removal. Removing the policy-revision comparison made the older
access-decision test fail because it wrongly returned success. The comparison
was restored immediately. Raw output stays outside the repository in
`catalogue-policy-mutation.log`.

PASS: all 118 tests in `memory-initial-delivery.test.ts` passed twice under
`nice -n 10`, in 1,003.19 and 773.79 seconds. The PNG regression also passed
after adding an assertion that the released input names its uploaded file.
All 104 related authority, Memory and packaged-turn tests passed. The fixtures
used the shared disposable PostgreSQL database and their own NATS and gateway
processes. No full root suite ran.

PASS: full workspace typecheck, including package and development-stack
projects; event catalogue; knip; changelog lint; changed-file ESLint with no
warnings; Markdown, README, dependency and size-debt checks; whole-stream-read
check. The recorded whole-stream-read count remains 303. Knip kept its two
existing configuration hints and returned success.

The first typecheck found three test hooks reading an unknown event directly.
The hooks now use the shared Memory event schema. The corrected server check
and the final full typecheck both passed.

### First fresh attempt with the Memory repair

Source: `642a732f2`. Claimed slot 1 at 19:47 UTC after load stayed below 8
for 198 seconds. Started `up.sh --fresh --id 1`. App-owner setup, the free
provider and website readiness passed. Website readiness took 58,822 ms.

The run reached `chat.message()` after both browser journeys returned. Those
journeys include chat, Stop, PDF, text-file and PNG replies and live viewing
at 390 px and 1280 px. All six files were delivered. The original PNG load
refusal did not occur in those checks.

The later direct HTTP chat failed. At 20:00:05 UTC the server recorded an
initial Memory refusal at `prepare`, with reason `operation_timed_out`.
Several dispatcher queues reported PostgreSQL connection timeouts at the
same time. The host's one-minute load was about 21 when failure was collected.
The exact slow read was not recorded. No timeout or retry was changed to hide
this failure. This fresh attempt is **FAIL** and contributes no consecutive pass.

Saved all 18 sanitised service logs before teardown, with none withheld. The
startup log is `repair-fresh-1-up.log`. The service copies and additional database,
event-store and OpenFGA logs stay outside the repository. Additional collection
was incomplete: teardown began before that collector finished, so computer-pod
logs from this attempt are missing. Later attempts must finish that capture
before teardown. This was not a
selector or browser-harness failure, so no same-install harness continuation
was used. A further fresh qualification must establish both required passes.

### Next fresh install and harness continuation

Source: `642a732f2`. Claimed slot 1 at 20:12 UTC after another 198-second
low-load window. App-owner setup, the free provider and website readiness passed.
Website readiness took 57,621 ms. Both browser widths passed chat, Stop and all
file replies. The later HTTP chat, uploads, computer lifecycle, audit and
spending checks completed without an initial Memory refusal.

The startup command returned **FAIL** at 20:35 UTC. Its parent process killed
the journey at the twenty-minute whole-run limit during sign-out. The final
spending screenshot had already been saved at 20:33 UTC. No individual step
had reported a failure, and the server logged no initial Memory refusal.

A controlled-clock regression reproduced that false timeout: a completed check
at minute nineteen was followed by a healthy next check, but the child was
killed at minute twenty. The failing test was committed before the fix.
The launcher now applies that same twenty-minute limit to stalled progress.
Only completed `PASS` and `SKIP` lines restart it. Ordinary output does not.
All individual browser, server, access, spending and Memory limits stay the same.
Six clock-controlled tests passed twice; the 61 related startup checks passed.

Continued only the remaining checks on the **same install**. Real sign-in was
repeated to obtain fresh browser sessions. Token-exposure probes, native
sign-out, reauthentication, member and catalogue replay verification, and the
web page check passed. The exact startup listener check was reused from
`stack.ts`; it passed, as did dispatcher readiness and `status.sh --id 1`.
This continuation is **PASS**. No chat, upload, audit or spending check was
repeated. Its raw output is `repair-fresh-2-remainder.log` and
`repair-fresh-2-startup-remainder.log`.

Saved computer logs and all 19 application service logs before teardown,
with no withheld lines or files. The startup command's failed result remains
recorded. The two required uninterrupted fresh startups then remained to run
with the corrected harness.

The final full typecheck passed again after the harness change. The new
watchdog files pass typed ESLint. Both edited functions in `stack.ts` have no
findings. Opting the entire old stack launcher into typed lint reports 23
existing findings outside those functions, compared with 24 before this repair.
The edited command runner now keeps its caught error as the cause. No lint rule
or size limit was disabled or raised.

**Packaged installs are affected by the same bug.** The packaged application
starts the same `apps/server/src/main.ts` and uses these Memory checks. The
live pilot can hit this refusal when using that code. This repair does not
update the pilot, and no pilot command or private file was used. Packaged live
qualification for this repair is **NOT RUN**.

### First uninterrupted fresh pass

Source: `7ee5eac8d`. Claimed slot 1 at 21:01 UTC after load stayed below 8
for 262 seconds. Ran `up.sh --fresh --id 1`. Website readiness took 42,627 ms.
The complete built-in journey returned success and printed `Stack ready` at
21:21 UTC. Both 390 px and 1280 px passed plain chat, Stop, PDF, text-file and
PNG replies, history and live viewing. HTTP chat, upload delivery, computer
replacement, audit, spending refusals, token checks, sign-out, replay and
loopback listener checks also passed. The server logged no initial Memory
refusal. Thirteen turns completed; two Stop checks and four intended spending
refusals account for the six failed-turn events. Seven files were delivered.

`status.sh --id 1` passed. Saved four computer logs and 17 application service
logs, with no withheld lines or files, before `down.sh --id 1` completed.
The startup log is `repair-fresh-3-up.log`. Screenshots written into earlier
receipt folders were archived outside the repository and those folders restored.
This is consecutive fresh pass **1 of 2**. Its upload screenshots are saved at
[390 px](fresh-pass-1-upload-390.png) and [1280 px](fresh-pass-1-upload-1280.png).
They show the earlier PDF reply; the complete PNG checks are in the startup log.

### CI fixture correction

The source CI passed lint, typecheck and event checks, but its launcher fixture
failed with `monitorJourneyProgress is not defined`. The fixture extracts the
launcher function and had not supplied its new import. The focused local test
failed for the same reason before the fixture changed. It now supplies the
actual monitor and also checks that the launcher passes the unchanged
1,200,000 ms stall limit. This changes only the test fixture. It does not change
the qualified product or journey.

All 26 launcher-refusal tests passed. The two focused launcher tests passed
twice after the final fixture cleanup.
The development-stack typecheck passed. Typed ESLint reports no findings in
its edited functions. The rest of this existing fixture has 19 findings outside
those functions, compared with 20 before this repair. No rule was disabled.

CI then found a TypeScript error in the fixture's final lint cleanup: a nested
callback lost the earlier function-type check. The local development-stack
typecheck reproduced `TS2769` before the correction. Saving the checked function
in a constant keeps its type inside the callback. The typecheck now passes, and
the two focused launcher tests pass twice again. Only the fixture changed;
the second fresh journey continues with the same product and journey code.

### Second uninterrupted fresh pass

Source at startup: `81f9dfd26`. Claimed slot 1 at 21:28 UTC after load stayed
below 8 for 197 seconds. Ran `up.sh --fresh --id 1`. Website readiness took
50,510 ms. The complete built-in journey returned success and printed
`Stack ready` at 21:48 UTC. Both widths passed plain chat, Stop, PDF, text-file
and PNG replies, history, previews and live viewing. HTTP chat, uploads,
computer replacement, audit, all four spending refusals, token checks,
sign-out, replay and loopback listener checks passed.

The server logged no initial Memory refusal. Thirteen turns completed, seven
files were delivered, and the two Stop checks plus four intended spending
refusals account for the six failed-turn events. The startup log is
`repair-fresh-4-up.log`. The upload screenshots at [390 px](fresh-pass-2-upload-390.png)
and [1280 px](fresh-pass-2-upload-1280.png) show the earlier PDF reply. The complete
PNG checks are recorded by the successful built-in journey.

Only the launcher test fixture changed between these two passes and during
the second run. The last code commit is `09dd2627f`; its application and journey
code is identical to the first passing source, `7ee5eac8d`. No product change,
reinstall, repeated chat message or harness continuation occurred between the
two required fresh passes. Both runs used the free stand-in; model spending was
0 euro cents.

`status.sh --id 1` passed. Saved four computer logs and all 17 application
service logs, with no withheld lines or files, before `down.sh --id 1`
completed. This is consecutive fresh pass **2 of 2**. Slot 1 is released.

The [small result](memory-repair-result.json) records both full passes. All
raw startup, application and computer logs stay outside the repository.
Final-head CI is pending at receipt commit time. The pull request records its
latest result; this receipt does not claim an independent review.
