# Catalogue renewal journey

Journey on a fresh dev stack: FAIL

Source: `43d1225e8d7c502476411ac0295c4f66779e4f76`. Secondary slot 1 only.
The required quiet period passed before claiming it: no other non-pilot journey
was running and the one-minute load stayed below eight for at least three minutes.
The final fresh source startup passed its 38 standard checks. The focused
expired-catalogue journey ran once with the free model stand-in. Paid spend: 0 cents.

## Steps and results

| Step | Verdict | What was observed |
| --- | --- | --- |
| Save 1,000 catalogue checks through conditional appends | PASS | Every append succeeded. The saved catalogue was expired and unavailable. |
| Restart only the claimed stack's models container | PASS | The production watcher saved failure before renewal. Old approval positions changed. |
| Confirm renewed availability | PASS | Restart to availability took 12,590 ms, including process startup. The two-second recovery deadline was unchanged. |
| Sign in and save a synthetic personal fact | PASS | The normal browser flow confirmed the save. |
| Send a chat message at 1280 px | FAIL | Conversation creation returned 200, but the browser kept the draft queued. No chat message was posted. |
| Use Recall at 1280 px | NOT RUN | The chat setup step failed first. |
| Send a chat message and use Recall at 390 px | NOT RUN | The first width failed before these steps. |
| Count dispatcher timeout lines | PASS | 0 before and 0 after; no increase. |

The screenshot shows the queued draft and Retry notice: [1280 px failure](failure.png).
The [small result file](result.json) records the verdicts and counts.

## Why the browser step failed

The database list of conversations was still catching up with the seeded burst.
The creation request
completed at 15:47:47 UTC. Its projection completed at 15:48:35 UTC,
47,962 ms later. The browser had already kept the message as a queued draft.
There were no later POST requests and no initial Memory operations or refusals.
This step never reached a chat turn or Memory Recall.
The [safe diagnosis](setup-diagnosis.json) contains only times, counts and status.

The retained journey harness now waits for the conversation projection checkpoint
to cover the seeded position before opening the browser. That correction was not
rerun: this task allowed one focused journey. No product timeout was raised and
no uncertain model or tool call was sent again. Full live qualification remains open.

Service logs and screenshots were copied before teardown. Raw files remain on the
box as `final-startup.log`, `focused-journey.log`, `server.log`, `conversations.log`
and `dispatcher.log`. The pilot, owner stack and Tailscale settings were untouched.

## Local checks

| Check | Verdict | Evidence |
| --- | --- | --- |
| Changed and nearby catalogue regressions | PASS | 52 tests twice; 94.89 s and 79.75 s |
| Wider Memory paths | PASS after fixture fix | 206 passed. One race hook also waited for a projection update inside admission. All four affected cases passed twice after using event-only writes: 38.68 s and 37.15 s. |
| Catalogue reload race | PASS after fixture fix | 46 checks passed; the remaining race passed twice with a separate concurrent publisher reader. |
| Expiry guard strength | PASS | Bypassing availability made the expiry refusal fail. Restoring the guard made it pass. |
| Root typecheck | PASS | Includes package and dev-stack scripts; server checked again after the test helper split |
| Changed-file ESLint | PASS | No errors or warnings; no size limit raised |
| Event catalogue | PASS | 179 event types agree |
| Knip | PASS | No unused-code findings; two existing configuration hints |
| Changelog and Markdown | PASS | Branch release note present; Markdown clean |
| Whole-stream read guard | PASS | Allowance reduced from 302 to 300 |
| Public privacy and secret scan | PASS | Checked before pushing |

All tests, lint, typechecks and builds ran under `nice -n 10`. No full root test
suite was run. Independent review was not run; the orchestrator owns that work.
Remote CI was not awaited.

## Make it right and work log

The policy, latest registration, renewal and installation Memory decisions share
the existing incremental reader. Every new event still passes the tool-policy
projection checks. Managed publications keep their full gateway binding checks.
Callers receive copies of saved state. The worker logs fixed cause labels only.
Worker scheduling and concurrent Memory test setup were split into named helpers.
Repeated history reads were removed. No dependency, event type or longer product deadline
was added. Shipped code: 143 added plus 35 deleted lines, 178 in total.

Failing tests were committed before the renewal repair and before the additional
Recall admission repair. The 3,000-check test requires renewal and Recall admission
each to finish in under one second, then refuses a later expired check.
A baseline fresh startup passed before the additional admission test found the
remaining full-history read. That stack was released before the completed repair.
The final fresh stack passed startup; its single focused journey exposed the
missing projection readiness step described above. The final slot was released.
