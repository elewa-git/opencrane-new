# First computer start after package warm-up

Journey on a fresh dev stack: PASS for the fresh-install checks, as accepted by the orchestrator.

The orchestrator's 1 December decision records desktop PASS at 6.9 seconds and load 4.27;
mobile PASS against the 20-second target at 17.2 seconds, accepted despite load 6.83.
The live install refusal also passed. The in-place update timing is NOT RUN here and will be
measured at the next operator pilot update because fleet tasks cannot run it.

The package source is `4ab79e3f0b8a91ec55d48de0b46e705d36d492b5`.
The [application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46700055222)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46700062864)
passed for that commit. [CI](https://github.com/elewa-git/opencrane-new/actions/runs/46700036634)
passed for the same commit. Both approval runs still held their image and approval
artifacts when package preparation began.

## What the package does

After install or update, it waits for every installed table filled from events and the worker
that delivers events to reach the recorded event position. It then runs the
nightly backup once, fetches sign-in discovery through the serving process and
checks that every eligible node was included in the computer image pull.
The sign-in request follows backup because backup restarts the server.
A failed step stops the command and names the step. Recovery installs stay empty.

## Live checks

The checks use a fresh package in secondary slot 1. Slot 2 is the live pilot and
was excluded from the slot wait. Each claim followed five minutes with slot 1
free and the one-minute load below 6. Package preparation creates the fresh
Kubernetes package; the separate Compose startup command is not part of this path.

The host has swap. Package startup used the documented
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` switch for that command.
The switch was recorded; the host check was not changed. The free model stand-in
handled the message. No paid model call was made; spending was 0 euro cents.

The desktop install completed one warm-up backup at 19:00:44 UTC before reporting
ready at 19:01:19 UTC. The image pull Job completed before readiness. The computer
used that cached image and downloaded no image layers on first start.
[Warm-up result](warm-up-result.json).

| Fresh install | Message to started computer | First reply | Load at Send | Highest timed load | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1280 px | 6.943 s | 10.577 s | 4.23 | 4.27 | PASS |
| 390 px, earlier attempt | 21.164 s | 24.316 s | 5.82 | 8.27 | FAIL: target and load |
| 390 px, second attempt | 17.208 s | 19.639 s | 5.79 | 6.83 | PASS: accepted against 20 s target |

The desktop computer was ready 10.658 seconds after the member joined.
The quiet wait meant the member sent the first message 64.508 seconds after
joining. The timing record includes both intervals.

The desktop screenshot shows the first message and its completed reply.
[Desktop reply](1280-first-reply-1280.png).
The [timing record](timings-1280.json) includes computer, volume and image timings.
Unsigned conversation history returned HTTP 401.

The second mobile attempt reached the computer in 17.208 seconds and showed a
reply in 19.639 seconds. Load rose from 5.79 at Send to 6.83. The orchestrator
accepted this result as PASS against the 20-second target on 1 December.
The checker still records FAIL because load exceeded its limit. Its raw result
is unchanged; the accepted journey verdict records the orchestrator's decision.
[Second mobile timing](timings-390-second-above-load-limit.json) and
[reply](390-second-load-above-limit.png).
The computer was ready 13.756 seconds after joining; Send followed joining by
7.625 seconds. Its image was already cached.

An earlier mobile attempt reached the computer in 21.164 seconds. Load rose
from 5.82 at Send to 8.27 during the measurement. It does not qualify under the
quiet-box rule. The checker records FAIL for that run; the requested quiet
measurement is NOT RUN for it.
[Mobile result above the load limit](timings-390-above-load-limit.json) and
[its screenshot](390-load-above-limit.png) are retained.

A further fresh mobile install also completed warm-up. Its driver waited up to
12 minutes for five minutes below load 3, to leave room for browser and computer
startup. That extra window did not complete, so it started no browser and sent no
message. This stricter preparation rule was only in the temporary journey driver.
The required measured load limit stayed below 6.
[Safe quiet-window result](quiet-window-result.json).

An earlier desktop attempt reached the composer but did not send a message:
load rose to 8.1. That attempt is NOT RUN for the timing requirement. Its
[checker result](timings-1280-before-send.json) is retained separately. The later check waited for quiet load
before Send. No product retry or timeout was changed.
[Earlier desktop composer](1280-browser-failure-1280.png).

The in-place update timing is NOT RUN here. It will be measured at the next operator pilot update.
The actual package upgrade command was
refused by `requirePilotOperator`: “Fleet tasks cannot update or roll back a
pilot.” The fleet marker stayed set and the guard was not bypassed. Fleet tasks
cannot run this measurement, so it remains pending for that operator update.

## Journey steps

1. Confirm CI and both image approvals for the product commit. Check that the
   artifacts have not expired.
2. Wait for a free secondary slot and five quiet minutes. Claim slot 1 and prepare
   a fresh package with the generated private settings file.
3. Install the package. Wait for the command to finish all four warm-up steps and
   report ready. Check that exactly one first backup succeeded.
4. Open the package through Playwright at the requested width. Sign in as the
   owner, invite the first member and give that member a personal assistant.
5. Sign in as the member, accept the invitation and skip welcome setup. Open a
   new session and send “Say hello briefly.” Measure until the computer reports
   that it started the turn, and sample load through the first visible reply.
6. Save the completed reply screenshot. Confirm that the new computer used the
   approved cached image and unsigned history returned HTTP 401.
7. On a separate fresh package, remove its backup key before install. Confirm
   that the first backup fails and the package does not report ready.
8. Copy screenshots and failure logs before package teardown. Run package-down
   and down for slot 1, then confirm that the slot is free.

## Live refusal

PASS: the separate install stopped with “Package warm-up failed during backup”.
The backup Job reported `member_keys_unavailable`. It did not report ready.
This is an operator action during package installation, so it uses the package
command rather than a browser control. [Safe result](refusal-result.json).

Startup and service logs were copied before teardown. They remain outside the
repository as `package-up.log`, `failure.log`, `refusal-backup.log`,
`deployment-server.log`, `deployment-worker-computers.log` and related service logs.
Only small safe results and screenshots belong in this receipt. Every completed
attempt ran package-down and down, then confirmed slot 1 was free.

## Local checks

- PASS: 306 installer checks ran twice. These cover the real install command,
  private settings, image pins, ownership and warm-up failures.
- PASS: 283 chart checks ran twice after updating the comparison with the old
  chart. The focused checks require the exact install and upgrade hooks. The
  comparison still detects changes to the Job's other fields.
- PASS: the existing update checks and the new warm-up cases. Changed cases ran
  twice, including a stalled warm-up, the failed pull reason and ownership checks
  without loading backup code.
- PASS: 42 catch-up and backup checks, twice. These cover Memory, routines and
  dispatcher progress and closing checkpoint connections before backup continues.
- PASS: the real Docker build context and its import checks, twice; four image
  source checks, twice. The image approval checks permit the new script by name.
- PASS: full typechecking, followed by the final package and dev-stack checks;
  event catalogue, Knip, changelog, Markdown and README checks.
- PASS: after the final fixture clean-up, all 52 update checks and six checkpoint
  checks ran twice. Both package typechecks also passed again.
- PARTIAL: ESLint was given the changed code files. The repository configuration
  excludes infrastructure, so it reported ignored files rather than checking them.

Two earlier full local runs found only an old expectation that image pull Jobs
ran before install alone. The comparison now allows the upgrade hook, while
focused tests check it directly. The original reports remain in
`perf-1193-s2-node-tests-1.log` and `node-tests-2.log`.

Three extra NATS certificate fixtures reached their existing process deadline
under load. One passed on a later focused check. The remaining two passed when
the one-minute load was 3.68 before and 4.67 after the run. No deadline changed.
The records remain in `perf-1193-s2-fixture-tests-1.log`,
`route-refusals-after-lazy-import.log` and `route-refusals-quiet.log`.

## Receipt and wording checks

- PASS: two focused wording checks first reproduced the missing journey decision
  and unclear warm-up explanations. Both passed twice after the corrections.
- PASS: full typechecking, event catalogue, Knip, changelog, Markdown and README checks.
- PARTIAL: ESLint was run on the two changed TypeScript files and the new wording
  test. The repository configuration ignores all three infrastructure files.
- NOT RUN: the live journey was not repeated. These corrections change wording
  and checks of that wording; product behaviour is unchanged.

## Code clean-up

Scheduled backup and warm-up share one checkpoint reader and one database
connection helper. The old reader was removed from the backup class. The existing
manual backup runner now serves both update safety and warm-up. Install and update
reuse the same computer image pull helpers. Read-only package commands load no
warm-up code. New errors retain their causes and use the structured logger.

The change has 254 added plus deleted lines of shipped code, including the Docker
file list. Tests, test helpers, release notes and documents are excluded.
No dependency or setting was added. The final fixture clean-up gives database
rows and the node list named values before passing them to other functions.

## Work log

- Added failing install, update and image-pull checks first in `0c28e1a7b`.
  They failed because warm-up and the upgrade hook were missing.
- Reused checkpoint reading, backup running and node image checks. Removed the
  replaced checkpoint reader from scheduled backup.
- Pinned two later fixes with failing checks first: read-only commands must not
  load backup code, and the application image must permit the new script.
- Kept the approved product commit unchanged through the live checks. The original receipt
  commit clarified fixtures and recorded the results and remaining conditions.
