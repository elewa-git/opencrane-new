# Personal chat welcome journey

Journey on a fresh dev stack: PASS

Date: 7 December 2026 (UTC). Source: [75640476d](https://github.com/elewa-git/opencrane-new/commit/75640476d6fdf2ce0f6452dbc8b24d59000bbd0c).
The final run used a fresh source development stack in secondary slot 1, real SSO,
and the free stand-in model. Two development accounts joined as members, one for
each width. Personal Memory was enabled. Real-provider spend: **0 euro cents**.

Startup used `APPROVAL_JOURNEY_ONLY=1 infra/dev-stack/up.sh --fresh --id 1`.
This supported option deferred the core browser journey so the members could start
with unfinished welcomes. Core browser journey: NOT RUN. The focused journey below
used the shipped pages, server, workers and computers.

## Steps and observed results

1. Waited until slot 1 was free and the one-minute load stayed below 6 for five
   minutes. The final sample recorded 327 seconds. Slot 2 was the live pilot and
   was left untouched. [Load check](load-wait.json).
2. Claimed slot 1 and started it with `--fresh`. Startup, service readiness and
   loopback-listener checks passed.
3. At each width, signed in a fresh test member and clicked **Skip welcome setup**.
4. Sent “Say hello briefly.” in a new personal chat. The response was HTTP 409
   with `reason: welcome_required`. The screen showed exactly one sentence with
   **Finish the welcome** as its link. The draft stayed editable. There was one
   message request, no queue, no reconnecting notice and no “Run interrupted”.
5. Checked that the blocked chat had no model budget reservation and its computer
   had no turn records. No model or computer work started for that message.
6. Followed the link and completed the survey, persona approval and welcome.
   The driver reused `approvePersona()` from `infra/dev-stack/browser-persona.ts`.
7. Returned to the original chat and deliberately sent again. Both chats received
   “Hello from your computer.” and finished normally. Their saved starts used
   `executionMode: restricted`, preserving the ordinary personal Memory path.
8. Saved all six screenshots directly into this receipt folder before teardown.
   Copied service logs to the private task receipts, ran `down.sh --id 1`, and
   checked that `status.sh --id 1` reported `free`.

| Width | Welcome refusal | Welcome completed | Same chat reply |
| --- | --- | --- | --- |
| 1280 px | [PASS](welcome-required-1280.png) | [PASS](welcome-completed-1280.png) | [PASS](same-chat-reply-1280.png) |
| 390 px | [PASS](welcome-required-390.png) | [PASS](welcome-completed-390.png) | [PASS](same-chat-reply-390.png) |

The [small result file](results.json) records the assertions. Account names are
masked in screenshots. Raw logs remain private and are not committed.

## Builder checks

All commands that ran tests, lint, type checks or builds used `nice -n 10`.
Database fixtures used the shared disposable test database.

| Check | Result |
| --- | --- |
| Initial server regression | Expected FAIL: an unfinished member got HTTP 200 instead of 409; test committed first |
| New-chat connection regression | Expected FAIL: the refused chat stayed disconnected; test committed first |
| Chat HTTP and access regressions | PASS: 70 tests; second targeted run PASS: 3 selected tests, 67 not selected |
| Chat read regressions | PASS: 9 tests in each of two complete runs |
| Related membership, direct-chat and survey tests | PASS |
| Changed web regression | PASS in its focused run and full suite |
| Full web suite, including Stop behaviour | PASS: 100 files, 1,738 tests |
| Root typecheck and final web typecheck | PASS |
| Web production build | PASS |
| ESLint on every changed code file | PASS, no warnings |
| Event catalogue | PASS: 179 event types agree |
| Knip | PASS, no unused code; two existing configuration hints |
| Changelog check | PASS |
| Whole-stream read check | PASS: 303 known reads and 5 rebuild reads, unchanged |
| Markdownlint | PASS |
| Public privacy and secret scans | PASS before push |

The build retains its existing Mermaid and NoVNC notices.

## Earlier attempts and corrections

Two earlier fresh attempts ended as FAIL and were torn down after their logs were
saved. The first driver incorrectly counted the startup provider verification's
model reservation against the whole installation. The assertion now checks the
blocked chat. The second driver saw the desktop reply but its Stop selector
matched two buttons. It now checks the composer's Stop button.

The second attempt's screenshot also exposed a persistent reconnecting notice
in a newly created chat. A failing web test pinned that behaviour. The refusal now
opens the saved chat's normal read connection after discarding the unsaved command.
The final fresh run above passed both widths with that correction.

Private evidence includes `attempt-1-startup.log`, `attempt-1-journey.log`,
`attempt-2-startup.log`, `attempt-2-journey.log`, `startup.log`, `journey.log`
and `down.log`. No raw logs or private paths are included here.

## Make it right and work log

- Reused onboarding history, conversation creation reads, session settings and the
  existing refusal handler. Added no dependency or event type.
- Shared send-error decisions and wording in the existing HTTP helper. Removed
  its unused export and a redundant Stop wrapper. Ordered Stop construction after
  the signal it receives; the full web suite verifies its behaviour.
- Kept Memory grants, credential checks, model-error handling and access checks
  unchanged. Shared, human and routine chats retain their existing rules.
- Committed failing tests first, added the intake refusal and link, then corrected
  the new chat's read connection from live evidence. Qualified both widths on the
  final source and released the stack.

Shipped code: **102 added plus deleted lines**. Tests, documentation and receipts
are excluded. The worktree remains available for review.

## Review fixes

The ordering regression sends messages through the HTTP route and the real NATS
store. A test worker reacts immediately when a message append succeeds. Its Memory
load, model call and computer turn are test doubles. Both unfinished and skipped
welcomes produce no append and no worker calls. Completing welcome then sending
the same request starts each test operation once.

Mutation check: PASS. Moving the welcome check after `chatCommand` made the
no-append assertion and all three no-work assertions fail, although the route
still returned the welcome refusal. The original ordering was restored.

The refusal now uses the named `WelcomeRefusalReason` type. Its type test first
reported the missing export. Two existing successful-send fixtures also failed
with `welcome_required`; both now complete welcome through the existing helper.
Their access and Memory assertions remain unchanged.

Journey verdict: PASS stands on the source recorded above. These fixes change
tests and a type declaration, with no change to runtime behaviour. A new journey
was NOT RUN and no development stack was claimed.

| Check for these fixes | Result |
| --- | --- |
| Four changed server test files | PASS: 164 tests |
| Repeat of the five changed cases | PASS: 5 tests; 159 other cases not selected |
| Root typecheck | PASS |
| ESLint on every changed code file | PASS, no warnings |
| Event catalogue, knip and changelog | PASS; knip reports two existing configuration hints |
| Markdownlint, public privacy and secret checks | PASS |
