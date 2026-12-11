# Packaged in-place update repair

Live operator journey on secondary slot 1: **FAIL**.

## Operator run on 11 December 2026

The operator used only secondary slot 1. Slot 2, its forwarder and private files,
and the owner stack were not accessed. No real model call was made. The stand-in
model was the intended provider for the planned package journey.

| Step | Verdict | Evidence |
| --- | --- | --- |
| 1. Wait for exact-head approvals | PASS | Both checks succeeded for `3fd277a75b3f98f619f2f04dc2cdb4a762640bf5`: [application run 48809127221](https://github.com/elewa-git/opencrane-new/actions/runs/48809127221) and [scanner run 48809133078](https://github.com/elewa-git/opencrane-new/actions/runs/48809133078). |
| 2. Install previous release `305e1e7ebe4885846394e0548121612a005c1fed` | FAIL | The successful old-release approval runs were [scanner run 47891268431](https://github.com/elewa-git/opencrane-new/actions/runs/47891268431) and [application run 47857261518](https://github.com/elewa-git/opencrane-new/actions/runs/47857261518), but GitHub reported zero retained artifacts for both. After correcting an initial detached-checkout setup error, `package-prepare --id 1` refused with the exact public message: `Package command refused; check pins, named secrets and slot ownership`. No approved image could be fetched, so installation did not start. |
| 3. Run guarded update from `3fd277a75` | NOT RUN | There was no previous-release package to update. |
| 4. Check update health, `/chat`, stand-in turn and fresh-preparation environment match | NOT RUN | No package was installed. Readiness, a chat turn and the rendered environment comparison were not exercised. |
| 5. Record rollback-impossible refusal and retry update | NOT RUN | The update command was not reached, so no rollback-impossible scanner message was produced. |
| 6. Remove package and release slot 1 | PASS | `package-down --id 1` and `down.sh --id 1` completed. `status --id 1` reported `free`. |

The first preparation attempt used a detached checkout, which has no branch name
for the exact-source approval guard. It was cleaned up. The retry used a fresh
checkout with a local `main` branch at the old release and reached the approval
lookup; it still refused because the old artifacts had expired. No local approval
or alternate image was used.

The update duration was **not run**. Models restarts were **0**; no package
deployment was created. No update settings, browser screenshots, saved chats,
or model replies are claimed. Slot 1 is free.

## What the source checks prove

The failing-test commit for this repair round is `549838a87`. Tests reproduced the
missing server settings, publication before refusal and misleading scanner-refresh
instruction before their fixes were applied. The earlier failing-test commit was
`66d75bbcc`.

| Finding | Repair and evidence |
| --- | --- |
| Live proof | FAIL at previous-release package preparation. The old exact-source application and scanner artifacts had expired, so the guarded update was not run. |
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
| Live operator journey | FAIL | Slot 1 cleanup passed, but old exact-source approval artifacts were unavailable before installation |

The normal ESLint configuration excludes infrastructure. The supplemental check uses
the installed rules with the repository's complexity, size and parameter limits.
It reports the existing findings separately instead of calling the whole files clean.
No lint limit or repository configuration was raised or disabled.

All tests, typechecks and lint commands use `nice -n 10`. No full root test suite or
local fleet batch ran. No dependency was added. Both package guides describe the
current settings and recovery rules. Raw logs stay outside the repository; only safe
summaries and filenames appear here.
