# Packaged in-place update repair

Live operator journey on secondary slot 1: **FAIL**.

## Latest operator run on 11 December 2026

Live evidence: **FAIL**. The guarded update completed successfully, and the
runtime settings repair passed its live checks. A stand-in chat turn did not
complete after the update. Both desktop and phone showed **Reply failed**;
the computer recorded `model_error` for both turns. This does not qualify the
complete user journey or close the independent review's live gate.

The run started at 18:18:29 UTC. The requested and tested target was
`e06d224074496f6f8f59f5d73aa650b235eeddf3` on `work/update-1294-s1`.
Its product code is unchanged from
`3fd277a75b3f98f619f2f04dc2cdb4a762640bf5`.
The previous release was `305e1e7ebe4885846394e0548121612a005c1fed`.
Only receipts and screenshots are added by this operator run.

| Step | Verdict | Evidence |
| --- | --- | --- |
| 1. Check exact-source approvals | PASS | Old release: [application 48814741445](https://github.com/elewa-git/opencrane-new/actions/runs/48814741445) and [scanner 48814746961](https://github.com/elewa-git/opencrane-new/actions/runs/48814746961). Approved product commit: [application 48809127221](https://github.com/elewa-git/opencrane-new/actions/runs/48809127221) and [scanner 48809133078](https://github.com/elewa-git/opencrane-new/actions/runs/48809133078). All succeeded with both approval and image artifacts present and unexpired. |
| 2. Install previous release on slot 1 | PASS | Claimed slot 1 without breaking a lock. Prepared and installed the named old release with the generated values file and separate secondary test settings. Package check passed; `/chat` returned HTTP 200 and real test-account sign-in passed. |
| 3. Run guarded update | PASS | Ran the documented `package-upgrade --id 1` with the dev-box host-risk setting. It verified a copied backup, built and checked the computer image, applied the release and completed warm-up. Exit 0; no timeout or automatic rollback. Duration: **795.813 seconds**. |
| 4. Check health, stand-in turn and environments | FAIL | Models Ready with **0 restarts**; `/chat` HTTP 200; live server and models have `MEMORY_MCP_UPSTREAM=127.0.0.1:8080`. All **59** rendered container environments match fresh runtime defaults, including saved Helm hooks. Existing namespace, volumes, bootstrap, runtime Secret and sign-in settings were retained. After completing the member welcome, both 1280 px and 390 px turns failed with `model_error`. |
| 5. Record scanner refusal and successful path | PARTIAL | The installed approval remained valid for rollback, so no scanner-expiry refusal occurred. The successful guarded update path passed in step 3. Live expired-approval refusal: **NOT RUN**; no approval was changed or bypassed to force it. |
| 6. Tear down and confirm slot free | PASS | Removed this run's temporary sign-in app. `package-down --id 1` and `down.sh --id 1` passed. Final `status.sh --id 1` reported `free`. |

The old release's named branch already had its renewed approvals. The current
receipt-only target head did not have its own image approvals, so this run
requested both workflows for that exact head. [Application 48846009561](https://github.com/elewa-git/opencrane-new/actions/runs/48846009561)
and [scanner 48846014683](https://github.com/elewa-git/opencrane-new/actions/runs/48846014683)
both succeeded with their approval and image artifacts present and unexpired.
The update reported that it applied application approval run 48846009561.
[CI 48828911189](https://github.com/elewa-git/opencrane-new/actions/runs/48828911189)
passed for the tested target head.

The ownership guard requires installation and update to use the same worktree
path. This run temporarily switched the clean target worktree to the existing
named release branch for installation, then back to `work/update-1294-s1` for
update. Both checkouts were clean and their exact commits were checked. No
ownership file, namespace annotation, approval or guard was edited. No local
`main` ref moved. The old release branch was retained.

### Update timing and retained state

The guarded command started at **18:41:02.419 UTC** and finished at
**18:54:18.229 UTC**: **13 minutes 15.813 seconds**, exit 0.
It recorded previous Helm revision 1 and completed without a scanner refusal,
a timeout or a manual change to the installed environment.

The old runtime Secret had no `MEMORY_MCP_UPSTREAM`. Its identity and complete
stored data remained unchanged after update. The rendered settings supplied
the missing value to the live server and models processes. Namespace identity,
all claim identities and bound volumes, the completed bootstrap Job and the
sign-in Secret's identity and data also remained unchanged. The environment
comparison allows only the documented server scanner digest difference from
fresh preparation and checks that digest's exact approved value.

The models container was Ready with zero restarts during rollout, after update
and after the failed browser turns. Final pod: `server-f4bff64df-29hp7`.
Its approved application image digest was
`sha256:51ddc592c481b11f06d8bff742ac4364765cb3d42dbeed7fe7ae668d70ee2fb2`.

### Browser evidence and tooling corrections

The old release passed sign-in, first-owner claim, applied owner permissions,
qualification-provider verification and member invitation acceptance. Its
additional baseline reply failed before update. Preservation of an already
successful reply and PDF was therefore **NOT RUN**.

- [Old release: failed reply at 1280 px](screenshots/previous-release-reply-failed-1280.png).
- [Updated release: failed reply at 1280 px](screenshots/updated-reply-failed-1280.png).
- [Updated release: failed reply at 390 px](screenshots/updated-reply-failed-390.png).

The operator corrected these helper mistakes and reran the affected steps:

- The first install command omitted the public sign-in settings file. Preflight
  refused before installation. Supplying that file let the same install pass.
- The browser helper expected the earlier cookie name and an invitation selector
  that no longer exists. It now checks the secure `__Host-` cookie and uses the
  ordinary invitation flow, which creates the assistant automatically.
- The first updated browser attempt omitted the required member welcome. Its
  screenshots show **Finish the welcome**. The existing `completePersonalWelcome`
  helper then completed the ordinary survey, persona approval and welcome. Only
  after that did the final desktop and phone turns run and fail in the product.
- The first retained-volume comparison included an `undefined` field in live
  objects that was absent from the saved JSON. Comparing the existing identity
  fields showed no changed, added or removed claim. Omitting that absent field
  in the live snapshot made the complete inspection pass.

These corrections changed only private operator helpers. No product code,
installed defaults, timeout, approval or rollback guard was changed. Completed
claim and provider commands were not resubmitted, and failed turns were not
replayed to obtain a passing result. The final browser attempts used separate
ordinary sessions for the two requested widths.

Private logs remain in the operator receipt directory
`dev-stack-1-update-1294-run4`, including `package-upgrade.log`,
`update-duration.json`, `after-corrected.log`, `updated-corrected.log`,
`final-health-summary.json`, computer diagnostics and teardown logs. Secret
values, raw environments and private snapshots are not committed.

Only slot 1 was operated. Every shell exported `DEV_STACK_ID=1`; each stack
command explicitly selected `--id 1`. The generated directory was printed and
checked to contain `dev-stack-1` before use. Slot 2, its forwarder and private
files, the owner stack and port 44200 were untouched. No secret value was
printed. Model traffic used the qualification stand-in; real model calls and
spend were zero. No root test suite or fleet batch ran.

## Earlier operator runs

The third run stopped at a refused slot-1 claim while another worktree held
the slot. It did not install or update a package or remove the occupying stack.
Its detached checkout could not fetch approvals; the current run used named
branches without moving any local `main` ref.

The first run stopped because the old release's approval artifacts had expired.
Those artifacts were refreshed before the later attempts.

The second run fetched the old release's application and scanner approvals and
prepared its package namespace on slot 1. Installation was invoked without the
generated `--values` path and refused with:
`Package command refused; check pins, named secrets and slot ownership`.
The guarded update and health checks were not run. Its `package-down --id 1`
and `down.sh --id 1` completed, and status then reported `free`.

During that earlier run, a helper read the default owner directory's file
listing and sanitised `failure.log` without exporting `DEV_STACK_ID=1`.
No owner command or port 44200 connection ran, and no secret value was printed.
That boundary crossing stopped that run. It did not recur in the latest run.

## What the source checks prove

The failing-test commit for this repair round is `549838a87`. Tests reproduced the
missing server settings, publication before refusal and misleading scanner-refresh
instruction before their fixes were applied. The earlier failing-test commit was
`66d75bbcc`.

| Finding | Repair and evidence |
| --- | --- |
| Live proof | FAIL. The guarded update passed in 795.813 seconds. Final models were Ready with zero restarts, the Memory setting reached both live processes and all 59 container environments matched fresh defaults. Desktop and phone stand-in replies failed with `model_error` after the member welcome completed. |
| Missing generated settings | Both update steps supply `runtimeSettings`. One chart helper gives the generated defaults to every server, model, worker and backup container that reads the runtime Secret. Tests compare full environments with actual public preparation output in all three model modes, resolving Secret references. They keep the old Secret's keys fixed so new defaults cannot leak into that fixture. The completed bootstrap Job stays unchanged. |
| Refusal happens too late | The public `upgradePackage` entrypoint checks the saved release's scanner approval before publication or host preflight. Its fixture records zero publication calls, zero host checks, zero cluster mutations and no backup or Helm update on refusal. Checks before backup and before Helm remain. |
| Misleading recovery instruction | The message explains that the saved approval has expired or has less than an hour left. Scanner-only refresh changes the serving Deployment and ConfigMap, not the saved Helm revision. The next step is an operator recovery plan from a verified backup into a fresh installation. A fixture with a fresh serving scanner and an expired saved approval still refuses. This is source evidence, not a live recovery qualification. |
| Expired-target tests | The installed approval remains valid while only the target expires, either before backup or during the build. Tests assert the actual exception separately from structured logs. Removing the target check in memory makes both tests fail because the update succeeds. The margin case also asserts that no backup ran. |
| Helper style | Helm rendering and release changes have separate named functions. Buffer conversions name the bytes first. The fixture explains why explicit values override the unchanged Secret. The expected Secret reference has a name. |

The server's new scanner digest is the expected update-only environment difference;
the comparison checks its exact approved value. Every other compared value must match
fresh preparation. A future `NEXT_REQUIRED_SERVER_SETTING` added only to preparation
in memory makes all three environment tests fail on that missing setting.

The pilot guard moved unchanged to `journey-guard.ts`, beside the other fleet checks.
Tests still refuse empty and populated markers for update and rollback before cluster
access. This also keeps the already-large package command file from growing.

## Checks

The first two focused runs passed 114 tests each on `6bd11666b`, in 176 and 163 seconds.
CI then caught one fresh-chart compatibility failure: removing the worker's explicit
`MODEL_DECISION_URL` changed the approved chart output. The existing compatibility
test reproduced that failure locally before the repair. Its assertion was unchanged.

`e76cd13e8831adc52a3e2eeb6d6d92cedaee1c1f` preserves the worker entry in its original
place and reads its value from the generated update settings. The shared list omits
that one name for workers so it cannot appear twice. The full environment comparison
also rejects duplicate names. The targeted compatibility and environment checks pass.
The final runs include the full chart compatibility suite as well as the changed tests.
The receipt commit changes no product code.

| Check | Verdict | Evidence |
| --- | --- | --- |
| Earlier focused runs | PASS | 114 Node tests, twice |
| First CI run | FAIL | One fresh-chart compatibility assertion; reproduced locally and repaired |
| Compatibility repair | PASS | Five focused chart and environment tests; original assertion retained |
| Final expanded tests, first run | PASS | 398 Node tests; 177 seconds |
| Final expanded tests, second run | PASS | 398 Node tests; 150 seconds |
| Scanner refresh regression suite | PASS | 59 Vitest tests |
| Early rollback-check removal in memory | PASS | The public test rejected publication before refusal |
| Target-check removal in memory | PASS | Both expired-target tests rejected the omission |
| Future server setting in memory | PASS | All three modes detected the missing setting |
| Preload complexity | PASS | Every function is within 15; the old Helm helper scored 24 |
| Changed-function supplemental style | PASS | No new or increased finding against the reviewed source |
| Existing supplemental style debt | PARTIAL | Twelve findings in unchanged functions or file limits remain outside this repair |
| Full repository typecheck | PASS | Workspaces, package and development stack |
| Event catalogue | PASS | All 179 event types agree |
| knip | PASS | Two existing configuration hints; no unused-code finding |
| Changelog, README and Markdown checks | PASS | Current guides and branch release note |
| Changed-file ESLint | PASS | The normal configuration skips infrastructure; the supplemental result is above |
| Public privacy and secret scan | PASS | No finding in tracked text or the branch commit range |
| Web tests and build | NOT RUN | No web code changed |
| Live operator journey | FAIL | Guarded update and environment checks PASS; desktop and phone stand-in replies FAIL with `model_error`. Full teardown PASS; slot 1 is free. |

The normal ESLint configuration excludes infrastructure. The supplemental check uses
the installed rules with the repository's complexity, size and parameter limits.
It reports the existing findings separately instead of calling the whole files clean.
No lint limit or repository configuration was raised or disabled.

All tests, typechecks and lint commands use `nice -n 10`. No full root test suite or
local fleet batch ran. No dependency was added. Both package guides describe the
current settings and recovery rules. Raw logs stay outside the repository; only safe
summaries and filenames appear here.
