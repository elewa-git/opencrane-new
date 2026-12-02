# Gateway web access receipt

## Packaged fetch replies and current image

Date: 2 December 2026. Rework round 9 within the owner’s limits of 40 hours and
10 rounds. **Fresh journey: PASS at 1280 and 390 px. Total spend: 26 euro cents.**
The qualifying fresh installation spent 25 cents. An earlier browser run spent
1 cent before stopping on an old welcome view. Neither installation retained
reserved money at its final budget check.

### What changed and what was checked

The shell runs as UID 1001 and reads replies written by the bridge as UID 1000.
The replies folder has mode 0755, so the shell can read a reply but cannot delete
it. The failing container test was committed first in `f14f3e6be`; it failed with
Permission denied. The fix in `fa99863e2` leaves deletion to the bridge’s existing
one-minute cleanup. The same test returns two pages and a plain refusal.
It also passed twice using the installed command, without replacement command
source mounted into the container.

The computer was rebuilt and pinned at
`sha256:40141ff0e65660e4c1130daae8e9aca712bfe8179abe254a7600401ddfa66d96`.
It includes the waiting-request scan, bounded reply storage and named refusals.
The installed content and licence checks passed for all 400 computer components.
The running computers matched that pin. The command, request handler and response
module each matched the saved source hash in both computers before chat began.

The final rebase onto main `6dc865eff` completed. Both the gateway and member-budget
exports remain available. Main’s `ws` security update also needed an image licence
record update: a real scan found exactly one component change, from ws 8.22.0 to
8.23.1, still under MIT. All 583 application components passed. Every scanned Debian
package matched the authenticated Debian main indexes. Exact pins, source labels,
image identities, scan checksums and licence rules remain required.

The test fixtures now publish complete request files with an atomic rename, as the
shell does. This removes the observed incomplete-file race. Storage tests run as
bridge UID 1000 and keep the same 8 MiB volume and storage assertions.
The permission test runs in CI’s image job, which builds its computer fixture.

### Fresh package and browser journey

The qualifying product source was `09fa2d7c4`. Application approval
[46776749412](https://github.com/elewa-git/opencrane-new/actions/runs/46776749412)
and scanner approval
[46776755315](https://github.com/elewa-git/opencrane-new/actions/runs/46776755315)
both passed for that exact commit. All four artifacts were checked present and
unexpired before each package preparation. The installed application digest was
`sha256:f3f6bae3c6ae5105dcd2d0f2d18cc4ec36630bbe90a634e02a632175c94a977d`.

Only slot 1 was claimed. The resource monitor checked every 30 seconds through busy
periods and high load. The first claim followed a quiet period ending at 00:41:35 UTC.
After that installation was removed, the next quiet period began at 01:02:09 UTC;
the second claim followed its completed five-minute check at 01:07:39 UTC.
Each package used a new namespace and claims through `package-prepare --id 1`,
private preparation with the values file given once, and `package-up --id 1`.

The installer used the documented
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` exception.
The fleet marker was unset for individual authorised real-provider package and
browser commands. The real model checked the replies; settings checks made no
model calls. All eight required chat prompts were sent once in new conversations
and kept Memory off. Each consecutive-fetch prompt ran two separate commands;
each command completed, and both downloaded page titles were “Example Domain”.

| Required check | 1280 px | 390 px |
| --- | --- | --- |
| Empty list: fetch and summarise example.com | [PASS](fix5-fetch-1280.png) | [PASS](fix5-fetch-390.png) |
| Completed fetch appears in Activity | [PASS](fix5-activity-fetch-1280.png) | [PASS](fix5-activity-fetch-390.png) |
| Admin saves and reloads a list excluding example.com | [PASS](fix5-settings-restricted-1280.png) | [PASS](fix5-settings-restricted-390.png) |
| Same fetch is refused and explained plainly | [PASS](fix5-refused-1280.png) | [PASS](fix5-refused-390.png) |
| Refused command appears in Activity | [PASS](fix5-activity-refused-1280.png) | [PASS](fix5-activity-refused-390.png) |
| Capability answer names web access through the organisation’s gateway | [PASS](fix5-capabilities-1280.png) | [PASS](fix5-capabilities-390.png) |
| Two fetches in a row both return their pages | [PASS](fix5-consecutive-1280.png) | [PASS](fix5-consecutive-390.png) |
| Both consecutive commands complete | [PASS](fix5-consecutive-1280-commands.png) | [PASS](fix5-consecutive-390-commands.png) |

**Earlier browser run: FAIL before the required chat prompts.** The saved welcome
was complete with one saved answer, but the browser script waited on its earlier
view. A separate read-only browser check showed the completed welcome. The script
was corrected to reload that completed saved view and keep the completed-page
assertion. No timeout or assertion was loosened. That installation was removed
before the qualifying fresh run. The required chat prompt count in the earlier
run was zero. Its logs and screenshots remain private; examples are
`attempt1-web-journey-result.json`, `attempt1-journey.log` and
`attempt1-welcome-observed-390.png`.

**Teardown: PASS.** Each installation saved 25 sanitised service logs before
`package-down --id 1` and `down.sh --id 1`; both commands exited zero.
The final slot status is `free`, the package namespace is absent, and the owned
forwarder stopped. Both computers ended ready with zero restarts. The memory
worker recorded three restarts during the qualifying run and was ready at final
collection. Its current log was empty; this journey did not establish their cause.

### Checks for the packaged fetch fix

| Check | Verdict | Evidence |
| --- | --- | --- |
| Affected tests after the final rebase, twice | PASS | 28 tests in each run, including the two-user command and member-budget contracts. |
| Installed computer checks | PASS | Six bridge, supervisor and terminal tests; the separate-user installed-command probe also passed twice. |
| Chart comparison after the first rebase, twice | PASS | 283 tests per run; the later main change did not alter those files. |
| CI image-job assignment, twice | PASS | All 11 grouping tests passed in each run. |
| Package licence tests, twice | PASS | 85 tests per run; five application-approval tests also passed. |
| Full typecheck after the final rebase | PASS | All workspace, package and dev-stack checks passed. |
| Events, Knip, changelog and changed-file ESLint | PASS | 178 event types agree; two existing Knip hints; no ESLint warnings. |
| Package licences and image scan | PASS | All eight roles pass; 400 computer and 583 application components. |
| Markdown, public privacy and secret scan | PASS | Checked again for this receipt before pushing. |
| Hosted source CI | PASS | [46776759041](https://github.com/elewa-git/opencrane-new/actions/runs/46776759041) passed on `09fa2d7c4`. |
| Full local root suite and full local root lint | NOT RUN | Focused tests and changed-file ESLint were used. |

All tests, typechecks, builds and lint commands used `nice -n 10`.
The focused service tests used the shared disposable test database. Raw logs,
scans and captures remain outside Git. Relevant files include `permission-red.log`,
`rebase-tests-1.log`, `rebase-tests-2.log`, `application-inventory-red.log`,
`application-debian-main.log`, `image-licences-final.log`, `typecheck-rebase.log`,
`journey.log`, `spending-final.json`, `run-exit.log` and `slot-wait.log`.
[The small result file](fix5-result.json) records the final checks and integer cents.
Finding 3’s extra guard-strength tests remain logged under the owner’s instruction.
The PR remains draft. Earlier runs below are historical.

## Review fixes for storage and waiting requests

Date: 1 December 2026. Slice 2 of 3; rework round 8 within the owner’s limits
of 40 hours and 10 rounds. Findings 1, 2, 4 and 5 are addressed in this round.
Finding 3 remains logged: the admin guards exist and the review showed missing
coverage, without a demonstrated bypass. The owner excluded those extra tests
from this round.

**Journey: NOT RUN in this round.** The owner requested focused tests for storage
and concurrency because the existing journey does not cover those behaviours.
The earlier fresh-install PASS below remains evidence for that earlier source.
No dev stack was claimed, and no model calls or extra spending were needed here.

The failing tests were committed first in `78f0eea45`. The fixes are in `e4103c882`.
Two tests used a disposable Docker container with an actual 8 MiB memory volume. Before the fix, both saw
`ENOSPC` and no reply. The fifth-request test also failed: four requests finished,
but the waiting request had no response. Those were expected failures.

The bridge now counts and writes replies one at a time. Successful replies share
6 MiB; all replies together stay within 7 MiB, including the space reserved for small files.
The remaining space permits small storage refusals and shell requests. The command
removes replies after reading them. Unread replies expire after one minute; if
unread refusals fill the reserve, newer replies replace the oldest ones. A failed
write removes its partial file before returning a named storage error. A finishing
fetch also checks for waiting request files, while the four-fetch limit stays in place.

The focused tests cover consecutive and concurrent maximum-size replies, a partial
write after real storage exhaustion, recovery after space is released, a fifth
waiting request and named invalid-input and fetch-failure replies. The listed style
changes expand branches and separate chained calls. Comments explain the shell-file
checks and the order of replay and final admin checks. README wording describes
what the settings folder does.

The rebase onto `bfdf8dc11` completed. Both main’s add-on controls and this change’s
web-domain controls remain in the integration register. The search test checks one
register read and exactly three requests overall, including the two settings reads.

The first checks also caught an unsupported asynchronous file-stat option and an
unused exported refusal type. Both were corrected. The first web test run timed
out while loading the component inside each test. Importing it before the tests
keeps that loading outside the test clock. Time limits and assertions were retained;
the search test also checks all three expected requests after the rebase.

Own checks on the fixes:

| Check | Verdict | Evidence |
| --- | --- | --- |
| Changed tests twice | PASS | The first broader run passed 105 tests in 495.10 s. The final changed-test run passed 72 tests in 313.73 s. All three storage tests also passed together separately in 5.76 s. |
| Web tests twice on the committed fixes | PASS | Both final runs passed 63 tests, in 21.76 s and 19.53 s. |
| Full typecheck | PASS | All workspace, package and dev-stack checks passed. |
| Event catalogue | PASS | All 178 event types agree. |
| Knip | PASS | Two existing configuration hints remain. |
| Changed-file ESLint | PASS | No warnings. |
| Changelog | PASS | The branch release note is present. |
| Whole-stream reads | PASS | The recorded counts remain 303 known and 5 rebuild reads. |
| Focused dependency check | PASS | The request and response modules have no dependency violations. |
| Markdown | PASS | The complete Markdown check found no issues. |
| Public privacy and secret scan | PASS | Tracked text is clear of private details; the commit-range secret scan is CLEAN. |
| Full root suite and full root lint | NOT RUN | Only the requested focused tests and changed-file ESLint ran. |
| Fresh-install journey for this round | NOT RUN | The owner requested focused proof for the two new behaviours. |

The root runs used `nice -n 10 npx vitest run` with two workers and the shared
disposable test database. The first run selected `web-storage.test.ts`,
`web-requests.test.ts`, `web-fetch.test.ts`, `web-template.test.ts`,
`egress-domains.test.ts`, `egress-admission.test.ts` and `egress-gateway.test.ts`.
The final changed-test run selected storage, requests and admission. The web runs
used `nice -n 10 npm run test -w apps/web -- --watch=false` with only `app.spec.ts`
and `integrations/web-domains.spec.ts` included. Typecheck and lint checks also
used `nice -n 10`.

Raw gate logs stay outside the repository. Their names include
`changed-tests-final.log`, `storage-final-1.log`, `web-final.log`,
`web-final-repeat.log`, `typecheck-final.log`, `eslint.log` and `knip-2.log`.

## Journey-only run four after the instruction fix

Date: 1 December 2026. **PASS** at 1280 and 390 px. This was a journey-only
run for draft PR #1243, not another rework round. It used a fresh slot 1 packaged
installation. The live pilot in slot 2 and the owner stack were not targeted.

| Required journey | 1280 px | 390 px |
| --- | --- | --- |
| Empty domain list: fetch and summarise example.com | PASS | PASS |
| Fetch appears as a completed command in Activity | PASS | PASS |
| Admin saves and reloads a list excluding example.com | PASS | PASS |
| Same fetch is refused and explained plainly | PASS | PASS |
| Refused command appears in Activity | PASS | PASS |
| Capability answer names web access through the organisation's gateway | PASS | PASS |

Both capability answers say: “I can reach the web through your organisation’s
gateway.” The desktop refusal says the gateway “did not allow access to
example.com” and offers an upload or an admin change. Each of the six required
requests was sent once in a new conversation. All six kept Memory off.
The saved command details confirm completed fetches and failed blocked commands.

**Package and resources: PASS.** The receipt tip `00f95ddc9` was kept on a backup
branch. The local branch temporarily used approved product source `a87d50cb1`,
then returned to the receipt tip after teardown. Both approval runs and all four
artifacts were checked present and unexpired before preparation. Application
approval `46711685561` and scanner approval `46711692597` cover that source.
The computer digest was
`sha256:82a297a29a9a088aebb486c94c6af100faeb34b129a6ebdf7fab86bb79802dff`.
Both computers were ready with zero restarts at the final observation.

The resource wait began at 20:37:38 UTC. Load rose above 6, so the monitor kept
checking every 30 seconds. A continuous quiet period began at 21:02:08 UTC;
slot 1 was claimed after five minutes, at about 21:07:15 UTC. The final scheduled
sample rounded the elapsed period down to 299 seconds; the claim occurred after
300 seconds. Total waiting was about 30 minutes, within the two-hour allowance.
Slot 1 was free, its package namespace was absent and disk pressure was clear
throughout the qualifying quiet period. Pilot slot 2 was excluded as instructed.

Preparation created new ownership and a fresh namespace. The documented host
exception `OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` was used for
package startup. The fleet marker was unset only on individual real-provider
package and browser commands. Every stack command selected id 1, and every
browser invocation set `DEV_STACK_ID=1`. Credentials were supplied by private
file references. Settings and reload checks made no model calls. Real-model
answers were used for the fetch, refusal and capability behaviour.

**Spend: 17 euro cents.** The installation started at 0 cents and finished at
17 cents for both today and the month, with 0 cents reserved. This includes
provider setup and onboarding. No required prompt was repeated.

**Collector interruptions: PARTIAL, then completed from saved state.** Onboarding
finished, but its final budget GET lost its socket. A separate read confirmed
welcome completion while the first browser kept its old view; the welcome answer
was not sent again. The desktop refusal was correct, but the collector's wording
assertion omitted “did not allow”. Its saved answer and Activity were checked
before continuing with only the remaining requests. One continuation also read
Settings before loading finished; it then waited for the saved-settings label.
These interruptions did not require a product change or another model answer.
The result keeps all six original required replies and the final verdicts.

**Own checks: PASS.** Full typecheck (424.34 seconds), event catalogue
(0.76 seconds), Knip (10.23 seconds, two existing configuration hints), Markdown
(24.95 seconds) and changelog (0.52 seconds) passed under `nice -n 10`.
Privacy passed and the secret scan was CLEAN. Product tests and full root lint
were **NOT RUN** again for this receipt-only change. Changed-code ESLint was
**NOT RUN** because no code files changed. Earlier source checks remain below.
Hosted CI on `00f95ddc9` passed; CI for this new receipt commit is separate.

**Cleanup: PASS.** Startup and service logs were saved before teardown.
`package-down --id 1` and `down.sh --id 1` both completed, the package namespace
was absent and `status.sh --id 1` reported `free`. The forwarder stopped.
The worktree remains for review. No product files changed in this run.

[Result and replies](journey4-result.json),
[desktop capability](journey4-capabilities-1280.png),
[mobile capability](journey4-capabilities-390.png),
[desktop fetch and Activity](journey4-activity-fetch-1280.png),
[mobile fetch and Activity](journey4-activity-fetch-390.png),
[desktop saved restriction](journey4-settings-restricted-1280.png),
[mobile saved restriction](journey4-settings-restricted-390.png),
[desktop refusal](journey4-refused-1280.png) and
[mobile refusal](journey4-refused-390.png) record the completed paths.

Raw records remain outside the repository. Useful filenames are `slot-wait.log`,
`package-prepare.log`, `prepare-secrets.log`, `package-up.log`, `onboard.log`,
`continue-journey.log`, `remaining-journey.log`, `command-details.json`,
`final-pods.json`, `log-capture-final.log`, `package-down.log` and `down.log`.
The following sections preserve earlier runs and their verdicts.

## Round three fixes and fresh package journeys

Date: 1 December 2026. Rework round 7, within the owner's limit of 10.
All three rebases finished. The first used main `47e74f3ef`; the second used
`d0c7082f0` after main added the terminal and organisation tools. The final rebase
used `9ce9e7a52`, which changed documents and one qualification test. Runtime files
remain byte-for-byte identical to approved source `a87d50cb1`. Main’s terminal
and organisation tools are preserved. The live pilot was not inspected or changed.

### What stopped the computers

There were two linked failures. This PR creates `/run/computer-web` during startup,
but had added its writable storage only to the development computer template.
The packaged Helm template did not mount it. The first launch saved the supervisor
identity, then failed with `EROFS` while creating that folder on the read-only root
filesystem. A fresh package with the restart fix exposed this first error directly.

Kubernetes keeps the Pod's temporary `emptyDir` volumes when just its container
restarts. The saved supervisor identity under `/run/executor` therefore remained.
The next launch used an exclusive file create (`wx`), met that file and stopped
with `EEXIST`. This explains the repeated error from journey run 3. The image has
no supervisor record before startup. There is one startup call and no retry.
This was a container restart, not two supervisors or a repeated command.

**Main has the stale-record restart bug too.** A separate checkout of `47e74f3ef`
started a real Docker computer, then reproduced `EEXIST` after restart kept its
runtime files. Main’s released terminal image also reproduces that failure, with
its installed source and no replacement source mount. Its image digest is
`sha256:2fdaabdbc8beb25b2d3cf9d6722deb1d5473c96c0a2b4c70c792140430a6bd73`.
Current main still uses the same exclusive write.
Main does not create the web folder; the missing packaged web mount was specific
to this PR. No conclusion about the current pilot's health is claimed.

Test commit `fdcfd252c` reproduced the restart failure before fix `308d4471b`.
The fixture also reads Docker's newly assigned host port after restart.
The first process (PID 1) now opens the record without following symbolic links,
checks that it is an ordinary root-owned file with mode 0600 and one hard link,
then refreshes that checked file. A concurrent second supervisor is refused by
its existing PID 1 check, without changing the live identity. No file deletion,
launch retry, longer timeout or hidden exception was added.

Test commit `0da1b46bc` then required every packaged computer volume and mount to
match the development template. It failed for the missing web volume.
Fix `e30f1b25a` adds the separate 8 MiB memory volume at `/run/computer-web`.
The root filesystem stays read-only; the private Memory volumes stay 16 MiB each.

### Other failures found and fixed

The new restart test first reached an ordinary CI shard without its computer image.
Test commit `f0593786d` reproduced the missing assignment. Fix `1cf00a79b` adds it
to the existing image-fixture job and excludes it from all four ordinary shards.
No test is skipped or weakened.

The package README also exceeded its length limit. Exact chart commands now live
in the existing operator guide. The overview keeps its fixed headings and diagram,
and the README check passes. No limit or recorded exception was raised.

The first working package passed web fetches and refusals at both widths, but its
capability answer omitted the gateway. The PR had replaced the earlier instruction
for answering capability questions with a statement that web access exists.
Test commit `11ef72612` fails for the missing explicit instruction.
Fix `f5cbf2648` tells the assistant to name the organisation's gateway when asked
what it can do. The installed-model test checks that this instruction reaches the
model. Only a fresh answer check can show whether the model follows it. That final
check is NOT RUN, as recorded below.

The hosted chart comparison still expected the old computer without web storage.
Test commit `cd46b42e5` reproduces that exact difference and adds mutations for
web storage size, its mount and the read-only root filesystem. Fix `76f4a8c8b`
adds only the exact 8 MiB volume and mount to the expected baseline. The full
comparison still checks every resource field; no actual field is ignored.
All 283 render checks pass twice before cleanup. The test file also exceeded
its size limit and had an unused variable. Its values and render helpers now
live in `chart-render-fixture.mjs`; the unused variable is removed. No size limit
or lint rule changed. The final layout passes all 283 checks twice, in 54.44 and
55.14 seconds.
Its test file and fixture both pass Node-script ESLint with no errors or warnings.

### Source and image checks

- **PASS:** installed restart, concurrent-supervisor, assistant and terminal checks
  twice, six tests per run. They took 46.16 and 40.11 seconds. Every assertion uses
  the rebuilt image; the assistant check reads the actual upstream model instructions.
- **PASS:** all six brief checks twice, all 42 chart checks twice and all 11 CI
  partition checks twice after the rebase.
- **PASS:** full typecheck, events (176 types), Knip (two existing hints), changelog,
  Markdown, README checks and changed-file ESLint with no warnings. The chart's
  JavaScript uses the existing Node-script ESLint policy through stdin because
  the root configuration ignores infrastructure and its typed parser excludes it.
- **PASS:** installed source contents, protected execution paths, all 400 licence
  decisions and all 104 installed notice files. The component reviews equal main's
  reviewed inventory by their fields. Package licence checks pass for all roles.
- **PASS:** privacy and secret scans before the product push.

Application approval `46711685561` and scanner approval `46711692597` both pass
for source `a87d50cb152f32ef2f462ff9728bab158cd77950`. Both approval artifacts and both
image artifacts are present and unexpired. Hosted CI on that earlier source
found the old chart comparison described above.
The repaired comparison passes locally. Final hosted CI runs after this receipt
is committed; the PR Evidence records its result.

The computer was rebuilt from combined source `65ca8ec049eb3792084df6ba402ff07d2a35ec67`.
Its digest is
`sha256:82a297a29a9a088aebb486c94c6af100faeb34b129a6ebdf7fab86bb79802dff`.
Main's reviewed terminal dependencies are included. No dependency was added by
these fixes. Installed source files, protected execution paths, licence decisions,
package pins and source checksums are checked together.

Made right: the existing startup function checks the open file before changing it.
The chart reuses the development template's volume contract. Capability wording
stays in the existing tool instructions. No extra service or abstraction was added.
Access, money and Memory checks are unchanged.

The initial build and typecheck attempts were interrupted by SIGTERM. They were
not counted as passes. The recorded full typecheck and complete image build then finished.
The older-image native probe reproduced the missing instruction. An extra
source-mounted shell case timed out there; it is not evidence for the prompt cause.
Both native cases subsequently pass twice on the exact rebuilt image.

### Fresh package attempts

Only slot 1 was used. Pilot slot 2 was excluded from the wait and never targeted.
Each install started with a newly claimed slot, private package preparation and
private secret creation, then the packaged equivalent of `up.sh --fresh`.
Every later dev-stack command had `--id 1`. The Compose startup command was not mixed into
the Helm install. Approval and image artifacts were checked before preparation.
The recorded host exception was `OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366`.
The fleet marker was unset only for real-provider package commands and browser
commands. Keys were read by the existing setup tools from files, never printed.

1. **FAIL before services started:** the first host-preflight Pod was evicted for
   `DiskPressure`. No application or computer started and no model call ran.
   Startup records and the safe failure summary were saved before teardown.
2. **FAIL during computer startup:** the restart fix exposed `EROFS` creating
   `/run/computer-web`. Both current and previous computer logs and 23 service logs
   were saved before teardown. No model call ran.
3. **FAIL at the capability answer:** approved source `5d8477891` and image
   `sha256:8707dcf079ebe1222137eec08ec0619e4009f3413600866651fa30a007b15386`
   started both computers with zero restarts. At 1280 and 390 px, example.com fetches,
   Activity, saved/reloaded domain restrictions and plain refusals passed.
   Both capability answers offered online research but omitted the gateway.
   All six messages kept Memory off. Spend: **17 euro cents**, including one cent
   for onboarding. The welcome collector initially waited on an old view; a fresh
   read showed completion. No welcome answer or business request was resubmitted.
   The first six required requests were retained; the failed capability question
   was not retried. All 24 service logs and screenshots were saved before teardown.
4. **NOT RUN after the capability instruction fix:** source `a87d50cb1` has both
   package approvals, unexpired artifacts and passing installed checks. Slot 1's
   lock was held by another task during the final wait. Load then stayed too high
   to establish a new five-minute quiet period within the remaining allowance.
   No new slot was claimed, package installed or model request sent.

The first three quiet gates passed at 15:54:06, 17:16:22 and 17:37:41 UTC.
They required slot 1 free, no package in that slot, no disk pressure and load
below 6 for at least five continuous minutes, sampled every 30 seconds.
The three waits total about 105 minutes. An intermediate absolute deadline was
corrected to count waiting time, excluding active installs, tests and fixes.
The total waiting limit remains two hours.
The final monitor ran from 18:10:19 to 18:25:19 UTC, using the remaining
15 minutes. It recorded a held slot lock, then high load. The cumulative resource
wait is **120 minutes**, and its verdict is **FAIL: wait limit reached**.
The last continuous quiet period started too late to last five minutes before
that limit. The final image's fresh capability answer is therefore **NOT RUN**,
not a pass. No other task's stack was stopped or changed.

Total real-model spend for this round: **17 euro cents**. All three claimed
installations were removed with `package-down --id 1` and `down.sh --id 1` after
saving their available logs. The final wait claimed nothing, so it needed no
teardown. The remaining qualification is explicit; this capability is not done.

Old task build archives and unused build cache were cleared after the first
DiskPressure failure. No containers, volumes, tagged images or worktrees were
removed. More host space subsequently became available and disk pressure cleared
at 16:38:41 UTC. No host, network, runtime or daemon setting was changed.

Raw logs stay outside the repository. Useful filenames include `restart-red.log`,
`main-full-source-red.log`, `attempt2-computer-*-previous-observed.log`,
`capability-guidance-red.log`, `capability-native-red.log`,
`computer-build-rebase.log`, `web-journey-result.json`, `slot-wait-attempt3.log`,
`main-current-restart-red.log` and `slot-wait.log`.

### Screens and result records

[The completed journey result](fix3-attempt3-result.json) keeps all six replies,
individual verdicts and the 17-cent total. [The final source result](fix3-result.json)
records the remaining fresh check and the wait limit. These are separate results.

| Check on the completed fresh package | 1280 px | 390 px |
| --- | --- | --- |
| Example page fetched and summarised | [PASS](fix3-attempt3-fetch-1280.png) | [PASS](fix3-attempt3-fetch-390.png) |
| Fetch shown in Activity | [PASS](fix3-attempt3-activity-fetch-1280.png) | [PASS](fix3-attempt3-activity-fetch-390.png) |
| Restriction saved and reloaded | [PASS](fix3-attempt3-settings-restricted-1280.png) | [PASS](fix3-attempt3-settings-restricted-390.png) |
| Same request refused plainly | [PASS](fix3-attempt3-refused-1280.png) | [PASS](fix3-attempt3-refused-390.png) |
| Refusal shown in Activity | [PASS](fix3-attempt3-activity-refused-1280.png) | [PASS](fix3-attempt3-activity-refused-390.png) |
| Capability answer names the gateway | [FAIL](fix3-attempt3-capabilities-1280.png) | [FAIL](fix3-attempt3-capabilities-390.png) |

The final instruction fix needs a new fresh check at both widths. It must not
reuse the failed replies as a pass. The approved package source is `a87d50cb1`;
later changes affect documents and tests only. A later run can keep a backup of
the receipt tip, check out that approved source locally, run the fresh package,
then restore the tip before recording its result.

## Journey-only run 3 after round two fixes

Journey on a fresh dev stack: FAIL

Date: 1 December 2026. Fresh packaged installation in secondary slot 1.
Product revision: `2ec7ee47986da0dc1afabe15f05ca29d252c134c`.
Application approval `46638742096` and scanner approval `46638748185` still had
unexpired artifacts. The receipt-only tip was backed up, the approved product
revision was checked out for installation, and the tip was restored afterwards.
No product code changed in this run.

**PASS:** slot 1 was free, its package namespace was absent and the 1-minute
load stayed below 6 from **14:43:24 to 14:48:24 UTC**, checked every 30 seconds.
The five-minute gate passed before claiming slot 1. Slot 2 was the live pilot
and was excluded from the wait; no command targeted it or the owner stack.
Package preparation, secret preparation, installation and ownership checks passed.
Installer readiness did not establish that computers could start.

**FAIL:** both the owner and member computer pods repeatedly exited. Their
available logs report `EEXIST` in `recordSupervisorLaunch` while exclusively
creating the supervisor identity file. The initiating failure was not established;
this repeated error alone does not establish its cause. No pod, image or product
configuration was patched to get around the failure.

At both widths, the member submitted `fetch https://example.com and summarise it`
with an empty domain list. Each attempt remained at **“Starting your computer…
Your message is saved and will run when it is ready.”** after about one minute.
Neither produced an answer. The desktop Session panel showed Activity **0**.

| Required live step at 1280 and 390 px | Verdict | Observed result |
| --- | --- | --- |
| Fresh packaged installation in slot 1 | PASS | Approved package installed; ownership checked |
| Fetch and summarise example.com with no domain list | FAIL | Both submitted messages waited for the failing computer |
| See the gateway request in Activity | NOT RUN | No shell or gateway call occurred; desktop Activity remained empty |
| Save an admin domain list that excludes example.com | PASS | Saved `other.example.org`, reloaded and captured both widths |
| Repeat the request and read the assistant's refusal | NOT RUN | Computer startup blocked assistant execution |
| Ask what the assistant can do and read its gateway explanation | NOT RUN | Computer startup blocked assistant execution |

The fresh empty list was checked at both widths. The admin then saved and
reloaded the restricted list, and subsequently cleared it through the settings
screen before the direct fetch attempts. The settings change passes; it does
not qualify gateway enforcement or an assistant explanation.

The welcome runner also timed out after its unchanged 300-second wait while the
page showed “Checking completion of your saved answer…”. A separate read-only
page load showed welcome complete. The later direct fetch attempts continued
from that saved state, without repeating the welcome answer. The first direct
runner used a button selector for New session, which is a link; this private
runner error prevented its mobile submission. A separate mobile attempt used
the existing keyboard action and submitted once. These runner failures are
recorded separately from the failed computer startup.

Real-model spend: **1 euro cent**, with **0 euro cents reserved**, measured from
the fresh installation's starting budget through the final spending read.
Provider verification and persona setup used the real provider. The settings,
invitation and survey-input checks required no model call. No stand-in answer
was substituted for the required assistant behaviour, which could not run.
For real-provider secret preparation, installation and browser commands only,
`OPENCRANE_FLEET_TASK` was unset under the owner's standing authorisation.
Package installation used the documented host exception
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366`; no host settings changed.

[Small installation and result record](journey3-result.json).

| Capture | 1280 px | 390 px |
| --- | --- | --- |
| Fresh empty domain list | [PNG](journey3-settings-unrestricted-1280.png) | [PNG](journey3-settings-unrestricted-390.png) |
| Saved restricted list after reload | [PNG](journey3-settings-restricted-1280.png) | [PNG](journey3-settings-restricted-390.png) |
| Actual fetch waiting for the computer | [PNG](journey3-direct-fetch-1280.png) | [PNG](journey3-direct-fetch-390.png) |
| Welcome completion notice stalled | [PNG](journey3-failed-journey-1280.png) | [PNG](journey3-failed-journey-390.png) |

[Welcome complete after reload](journey3-welcome-observed-1280.png).
Startup and service logs were saved before teardown. Raw records stay outside
the repository: `package-up.log`, `computer-startup.log`,
`member-computer-first.log`, `web-journey-result.json`, `direct-fetch-result.json`,
`direct-fetch-mobile-result.json`, `spending-final.json` and the 24 separate
sanitised service logs recorded by `log-capture-final.log`.

**PASS:** startup and service logs saved before teardown; package removal and
slot teardown completed. The package namespace is absent, the owned forwarder
was stopped and slot 1 reports `free`.

Own checks: **PASS** full typecheck (506.29 s), event catalogue (176 types),
Knip (two existing configuration hints), changelog and Markdown (626 files).
All ran under `nice -n 10`. Changed-code ESLint and new tests are **NOT RUN**:
this run changes only receipts and screenshots. Earlier product checks remain
recorded below. Public privacy and staged secret scans are **PASS**.
The required journey remains failed and the PR remains draft.

## Earlier approval wait

**Run 3 — NOT RUN.** The package source fix passed both exact-source approval
workflows and hosted CI. This run then waited for slot 1 from **11:39 to 13:39 UTC**.
The slot was occupied or its status was unavailable during part of that wait.
When the slot was free, the 1-minute load never stayed below 6 for the required
five minutes. The longest observed qualifying period was **269 seconds**.
The full two-hour limit expired without a qualifying window. No slot was claimed
and no package was installed. No other stack was stopped or changed.

| Required live step at 1280 and 390 px | Verdict | Reason |
| --- | --- | --- |
| Fresh packaged installation in slot 1 | NOT RUN | The two-hour slot and load wait expired |
| Fetch and summarise example.com with no domain list | NOT RUN | No package was installed |
| See the gateway request in Activity | NOT RUN | No package was installed |
| Save an admin domain list that excludes example.com | NOT RUN | No package was installed |
| Repeat the request and read the assistant's refusal | NOT RUN | No package was installed |
| Ask what the assistant can do and read its gateway explanation | NOT RUN | No package was installed |

Real-model spend: **0 euro cents**. No real-provider package command ran, so the
fleet-marker exception was not used. No package-up command ran, so the development
host-risk exception was not used. The required fresh journey remains outstanding
before merge. The PR remains draft.

[Small wait result](round2-wait.json). The raw observations remain outside the
repository in `slot-wait.log`. The approved product revision is
`2ec7ee47986da0dc1afabe15f05ca29d252c134c`. A later packaged run needs that revision
and approval artifacts that have not expired; those artifacts are retained for one day.

## Earlier fresh-install attempts

**Run 1 — NOT RUN.** The first build stopped at the fleet provider guard. For
the fixes below, the owner requested a separate fresh journey. No secondary slot
was claimed and no package was installed during those fixes. The image checks use
disposable Docker containers and a local model stand-in; they are not
fresh-install evidence.

| Required live step | Verdict | Reason |
| --- | --- | --- |
| Fresh packaged installation in slot 1 | NOT RUN | Separate journey requested |
| Fetch and summarise example.com with no domain list | NOT RUN | No live assistant journey |
| See that request in Activity at both widths | NOT RUN | No live assistant journey |
| Exclude example.com, repeat the request and read the assistant’s explanation | NOT RUN | No live assistant journey |

Real-model spend: **0 euro cents**. The standing allowance was not used.

**Run 2 — NOT RUN.** Slot 1 became free and the load stayed below 6 for five
minutes. The slot was claimed, but no package was installed. The exact product
commit, `365069b744f5edfa5fb3e5aa9745a5ec27b2db06`, had no package approval runs,
so the application and scanner approval workflows were dispatched for that
commit on a temporary branch. Scanner approval run `46288234762` passed.
Application approval run `46288231858` failed three image/source consistency
tests: the application's reviewed helper hashes were stale for
`codex-config.ts` and `environment-tools.md`. The computer image was already current,
as the round two checks below confirmed. The package gate refused the image.
The slot claim was released without starting a stack.

| Required live step | Verdict | Reason |
| --- | --- | --- |
| Fresh packaged installation in slot 1 | NOT RUN | Application image approval failed source consistency checks |
| Fetch and summarise example.com with no domain list | NOT RUN | No package was installed |
| See that request in Activity at both widths | NOT RUN | No package was installed |
| Exclude example.com, repeat the request and read the assistant’s explanation | NOT RUN | No package was installed |
| Explain gateway web access at both widths | NOT RUN | No package was installed |

Real-model spend: **0 euro cents**. No real-provider package command ran, so the
fleet marker was not unset. The fresh-install journey remains required before merge.

Run 2 checks on 29 November 2026:

- **PASS:** slot 1 was free and the 1-minute load stayed below 6 for five minutes
  before the claim.
- **PASS:** scanner package approval, workflow run `46288234762`.
- **FAIL:** application package approval, workflow run `46288231858`; three
  image/source consistency tests failed.
- **NOT RUN:** package installation and all browser journey steps.
- **PASS:** workspace, package and dev-stack typecheck.
- **PASS:** `check:events`, 176 event types.
- **PASS:** Knip, with two existing configuration hints.
- **PASS:** changelog lint.
- **PASS:** Markdownlint, 625 files.

## Source and image

The computer image was built from source commit
`8feb078289279dd3197000c597af0ab2d3f260c9`. Its digest is
`sha256:c453cc9834218725d939c992dd7089f5692042a6676bd9c40c83a8ad88fce0f3`.
The image label and every installed computer source hash match that revision.
The template, package manifest, licence inventory and image evidence all name this
digest. The gateway also checks the saved turn mode before issuing a web pass and
before admitting a connection.

**PASS:** the image contains the command and the expected source. All 394 licence
entries passed: application packages use OSI-approved licences and the operating
system uses Debian main packages. All 104 required notice files are installed.
No runtime dependency was added.

**PASS:** both native computer tests passed twice on this image. They check model
request instructions and a real shell file exchange while direct shell sockets
remain blocked. They use a local stand-in model, not a paid provider.

**Earlier check on the previous image, PASS:** a disposable container started with
a read-only root and the
writable mounts from the packaged template. User 1001 could write and remove a
request in the new folder. The container was removed after copying its startup log.
This does not replace a fresh packaged installation.

## Settings screens with test responses

**PASS:** the production web build was opened in Playwright at both widths, using
test API responses. The screen loaded an empty domain list, saved
`other.example.org`, then cleared the list. It showed that an empty list allows
every domain. Neither width had horizontal overflow.

These are screen checks with test responses, not screenshots from a fresh install.
They predate the button-height fix. The current accessible refresh test passed
twice, but these captures do not qualify the updated screens, a real model’s answer
or a live gateway refusal.

| Setting | 1280 px | 390 px |
| --- | --- | --- |
| Empty list | [PNG](settings-unrestricted-1280.png) | [PNG](settings-unrestricted-390.png) |
| Restricted list | [PNG](settings-restricted-1280.png) | [PNG](settings-restricted-390.png) |

[Small screen result](settings-results.json).

## Own checks

These are the builder’s own checks.

| Check | Result |
| --- | --- |
| Focused tests | PASS: 797 tests in 14 files, twice |
| Full web suite | PASS: 1,701 tests in 94 files |
| Changed web tests | PASS: 63 tests in 2 files, twice |
| Native computer tests | PASS: 2 tests, twice |
| Web typecheck after the final settings change | PASS |
| Full workspace typecheck | PASS |
| Computer typecheck after the last source change | PASS |
| Event catalogue and schemas | PASS: 176 event types |
| Whole-stream read check | PASS: two superseded reads removed |
| Knip | PASS; two existing configuration hints |
| Package licences and source hashes | PASS |
| Changed-file ESLint | PASS |
| Changelog and README checks | PASS |
| Markdown | PASS |
| Production web build | PASS; existing CSS and dependency warnings |

Hosted CI and both package approvals pass for product revision `2ec7ee479`.
The latest fresh packaged journey is FAIL, as recorded above; the earlier wait was NOT RUN.

## Earlier failures and corrections

- The first event test failed because the organisation domain-setting event did
  not exist. It was committed before implementation.
- The old test computer could not start current source because its event package
  lacked the `memory-text` export. Its logs were copied before removal. A compatible
  image passed the native file-exchange and socket-refusal check.
- A completed file request was processed twice when its removal triggered a file
  watcher notification. The exchange test failed first; handling that notification
  fixed the cause.
- The old gateway route-count assertion expected eight routes. The new capability
  endpoint adds a ninth. The assertion now checks that endpoint’s path, audience
  and private backend too.
- The existing integration-search test counted every request. The Web access panel
  adds its own read, so the assertion now counts integration-list reads specifically.
- An existing workspace download test exceeded its unchanged five-second limit in
  the first full web run. Host load was above 30. Its timeout was left unchanged.
  A later full run with one worker and no other heavy check from this task
  passed all 1,701 tests, with unchanged timeouts. An intervening full run had
  passed 1,698 tests and timed out on the unchanged long-reply rendering test.
- A new diagnostic test first showed that the computer lost a nested network error
  code. The structured log now keeps bounded cause types and codes while omitting
  private error messages. That test passed twice after the fix.
- The TLS test gateway left its paired sockets open after a reply. All assertions
  passed but Vitest reported an unhandled `EPIPE`. The fixture now closes both
  sockets when either side closes or fails. A slow-page check also confirms that
  cancellation interrupts a response after its headers arrive.
- Two settings tests showed that failed reads and saves lost their diagnostic
  cause. The screen now logs only a fixed cause category or HTTP status. A failed
  save still requires reloading the saved list before another edit.
- The packaged template lacked writable storage for the new request folder. A
  test failed first against the read-only root setting. The template now mounts
  a small temporary volume there.

The two authorisation checks were also removed temporarily, one at a time.
Removing the domain check made the excluded-domain test fail with an allowed
connection. Removing the admin check made the settings test fail. Both checks were
restored before the normal gate runs. Adding an authorisation header to the website
request also made the credential-isolation assertion fail. That mutation was
restored too; no real credentials were used.

Raw logs and image-build captures remain outside the repository. Their filenames include
`native-startup.log`, `domain-mutation.log`, `admin-mutation.log`,
`header-mutation.log`, `changed-tests-initial.log`, `web-tests-final.log`,
`read-only-startup.log` and `computer-build-release.log`.

## Code cleanup

The shared domain schema validates events, API requests and the settings form.
The gateway owns capability issuance and admission together. Small transport,
file-exchange and turn-access functions keep those jobs separate. Cancelling a
turn reuses the existing access-removal path.

The superseded three-grant write API and its two whole-stream reads were removed.
Historical event readers remain so old data can still be replayed. Error records
keep bounded cause types and codes without private messages. No size limit was
raised and no runtime package was added.

The change has 1,035 added plus deleted shipped lines, counted from the branch’s
merge base. This includes runtime prompts, the Dockerfile, the writable-volume
configuration and package pins. Tests, READMEs and this receipt are excluded.

## Round one fixes

Date: 29 November 2026. The branch was rebased onto `7b971a0c7`; the rebase
finished without conflicts. The three reported tests first failed locally for
the same reasons as hosted CI: two expected values and two undersized buttons.

- The volume test now checks the complete list of memory volumes and their exact
  limits. Private, Codex, control and desktop storage remain 16 MiB each. The
  separate web exchange remains 8 MiB. No private-memory limit changed.
- The resume test now supplies the conversation id when building the expected
  Memory-free instructions. It still requires the earlier persistent thread.
  Private turns still open separate temporary threads and never resume that work.
- The Web access buttons were 36.5 px high. They now use the existing primary and
  secondary button styles, which require at least 44 px. The browser assertion
  still checks every visible button and link.
- Two new tests exposed private web access: the bridge used a private grant,
  and the gateway issued a pass and admitted CONNECT for a restricted turn.
  Both tests failed before implementation and were committed in `3ee088a13`.
  The bridge now uses the
  existing private-caller check. Pass issuance and CONNECT share a check of the
  saved turn mode, including when the organisation allows every domain.
- The hosted dependency check also found a cycle between the decision service
  and the new egress module. The local check reproduced it. The egress module now
  owns its input type, and the decision service extends that type.

An early typecheck found an unparsed event payload. The fix reuses the existing
event-data reader. One integrations run then failed before the browser assertions:
Angular compilation exceeded the unchanged 60-second startup limit while this
task ran several heavy checks together. The later integrations runs use one
Angular worker and run without other heavy checks from this task. No timeout,
retry or assertion was changed to hide that failure.

Journey on a fresh dev stack: NOT RUN. The owner requested a separate journey run.
No secondary slot was claimed. Real-model spend for these fixes: 0 euro cents.
The earlier screenshots and image checks do not qualify the changed source.

| Own check for these fixes | Result |
| --- | --- |
| Private-turn and gateway files | PASS: 162 tests in six files, twice; 515.58 s and 377.91 s |
| Complete integrations file | PASS: 97 tests, twice; 330.55 s and 337.16 s |
| Web access component | PASS: four tests, twice |
| Web exchange after extracting its setup from the proxy function | PASS: four tests, twice again |
| Rebuilt image, native computer and volume tests | PASS: eight tests, twice; 32.33 s and 33.26 s |
| Rebuilt image contents and licence checks | PASS: 394 components and 104 notice files; unchanged inventory |
| Package source/image check after updating the pins | PASS |
| Source-permissions Docker fixture | PASS: one test, twice; 12.37 s and 4.30 s |
| Typecheck, including package and dev-stack code | PASS |
| Event catalogue | PASS: 176 types |
| Knip | PASS; two existing configuration hints |
| Changed-file ESLint | PASS; no warnings |
| Dependency rules and baseline | PASS |
| Whole-stream reads, README rules and lint debt | PASS |
| Markdown and changelog | PASS |
| Production web build | PASS; existing CSS-size and dependency warnings |
| Public privacy and secret scan | PASS |
| Hosted CI for the pushed revision | Pending; the PR comment records the later result |

All test, lint, build and typecheck commands used `nice -n 10`. Database tests used
the shared disposable PostgreSQL service. No full root suite was run locally.
Raw logs remain outside the repository. They include `brief-1221-round1-red.log`,
`brief-1221-round1-private-red.log`, `integrations-green1.log`,
`changed-green2.log`, `integrations-isolated1.log`, `integrations-isolated2.log`
and `typecheck.log`.

The final cleanup moves optional web-service setup into a small named function.
The existing proxy function is the same length as before the private-web fix.
The four file-exchange tests were already green before this move and passed twice
after it. The computer typecheck and proxy ESLint check also passed again.

Hosted run `46278688476` then failed the package licence check because the pinned
computer image predated the private-web source changes. The local check failed
for the same reason. The image was rebuilt from `8feb078289279dd3197000c597af0ab2d3f260c9`,
and its source label, installed files and licences passed. All 394 reviewed
components are identical to the previous inventory. The image pins and source
hashes were updated only after those checks. No licence or source check was changed.

The eight native and volume tests passed twice on the new image. These checks use
the local model stand-in and do not start a shared stack. Their raw logs are
`computer-build.log`, `package-licences-red.log`, `image-native1.log` and
`image-native2.log`.

Hosted run `46280754628` reached the source-permissions fixture and failed because
the fixture did not create `opencrane-web.py`. The production Dockerfile now makes
that file executable. The same test failed locally before the fix. Test commit
`0f0067d0a` first added checks for the command link and executable access. The
fixture then gained the missing file with the same private permissions as its
other source files. It still runs the real Dockerfile permission commands and
checks every source file as UID 1000 with a read-only root. Both complete runs pass.

The dev-stack typecheck passes. ESLint also passes with no warnings, using the
dev-stack TypeScript settings explicitly because the root ESLint command excludes
infrastructure files. No repository lint setting changed. This fix changes only
the test fixture; the checked computer image and its source hashes are unchanged.
Raw logs include `source-permissions-red.log`, `source-permissions-final1.log`
and `source-permissions-final2.log`.

## Round two package checks

Date: 1 December 2026. The rebase onto `f29cb5d1a` finished without conflicts.
Application approval run `46288231858` failed three existing checks: the native
helper files in the application image differed from their reviewed hashes, and
the source checks rejected `codex-config.ts` and `environment-tools.md`.
The four source-review tests were run before changing the records. Both source
mismatches failed locally with the same actual and expected hashes as hosted CI.
The existing tests already cover these findings; no assertion needs changing.
Raw failing output is kept in `application-red-hosted.log` and `source-red.log`.

The released computer image already contains the current source. Its installed
source check passes against this checkout, as does the package licence check.
Its template, package pin, licence inventory and image evidence all agree.
The stale record was the application's native helper inventory.

The two reviewed helper hashes now match `codex-config.ts` and
`environment-tools.md`. The existing source-review tests failed locally before
the fix, and that failing evidence was committed first in `7f26bb465`.
The complete image-layer test then reproduced exactly the three hosted failures
with the old record. With the corrected record, all 23 tests passed twice,
in 368.533 s and 400.986 s. No assertion or approval rule changed.

The computer image did not need another rebuild. Its installed source matches
this checkout. Its template, package pin, licence record and image evidence all
agree on `sha256:c453cc9834218725d939c992dd7089f5692042a6676bd9c40c83a8ad88fce0f3`.
All 394 reviewed computer components pass the package licence check.
The application image was rebuilt and approved by CI for product revision
`2ec7ee47986da0dc1afabe15f05ca29d252c134c`.

- **PASS:** application approval run `46638742096`.
- **PASS:** scanner approval run `46638748185`.
- **PASS:** hosted CI, including `ci-ok`, run `46638705435`, attempt 2.
- **PASS:** four source-review tests twice and 14 native-source tests twice.
- **PASS:** all 23 image-layer tests twice, computer contents and package licences.
- **PASS:** full typecheck, including package and dev-stack code.
- **PASS:** event catalogue, 176 types; Knip, with two existing configuration hints.
- **PASS:** changelog and Markdown checks on the product revision.
- **NOT RUN:** changed-file ESLint; this round changes only JSON and Markdown.
  Hosted full lint passed for the complete branch.

The first hosted checks job stopped when GitHub returned HTTP 618 for the pinned
link checker. A fresh download passed its unchanged checksum. The unchanged
checks job was then rerun and passed. All four test shards and both fixture jobs
passed. The original failure remains recorded in `ci-checks-download-618.log`.

The product fix updates only the two stale recorded hashes. The release note
describes the successful approval.
It reuses the existing checks and adds no runtime dependency or function.
The slice has 1,035 added plus deleted shipped lines, measured from its merge
base `f29cb5d1a`. This fix accounts for four changed product-record lines.

Raw logs remain outside the repository. They include `application-red-hosted.log`,
`source-red.log`, `image-layers-red.log`, `image-layers-green1.log`,
`image-layers-green2.log`, `typecheck.log`, `native-source1.log` and
`native-source2.log`. The small check summary is in `round2-checks.json`.

Final receipt Markdown check: PASS, 626 files.
