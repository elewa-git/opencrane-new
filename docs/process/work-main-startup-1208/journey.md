# Fresh development stack startup

Journey verdict: **FAIL / PARTIAL**. The unchanged fresh baseline passed. The
post-fix attempt and its continuation failed. No consecutive fresh passes have
been established.

## Scope and starting point

Date: 8 December 2026. Initial source: `e0dd5f53f` on `origin/main`.
The task is to measure the first chat on one fresh secondary stack, fix the
measured cause, and pass the built-in journey on two consecutive fresh starts.
The browser checks must cover 1280 px and 390 px. The free model stand-in is used.

Slot 2 is the live pilot and is excluded. No owner or pilot command was run.
The slot wait began at 16:44 UTC. Slot 1 must be free and the one-minute load
must stay below 8 for three minutes before a claim. The wait is limited to two
hours. The task stops at 19:42 UTC, three hours after work began.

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

The two source review passes are exhausted. This newly observed live refusal
blocks qualification and needs an owner decision before another source change.
It must not be bypassed or hidden with a repeated message or a longer timeout.

This failed attempt does not count towards the two consecutive fresh passes.

| Check | Verdict | Evidence |
| --- | --- | --- |
| Fresh baseline: send to computer Pod Ready | PASS | Ready 20.339 seconds before send |
| Fresh baseline: image pull or existing image | PASS | Pod events say already present |
| Fresh baseline: send to first reply | PASS | 19,922 ms at 390 px; 25,700 ms at 1280 px |
| First post-fix fresh attempt, `041845a52` | FAIL | Welcome failure hidden by logout cleanup |
| Same-install continuation, `f61b15fbc` | FAIL | PNG reply refused during personal Memory load |
| First required consecutive fresh pass | NOT RUN | Pending |
| Second required consecutive fresh pass | NOT RUN | Pending |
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
