# Packaged in-place update repair

Live operator journey on secondary slot 1: **FAIL**.

## Operator run on 11 December 2026

The run used slot 1. The intended package settings use the secondary stand-in
model; no package or real model call ran. The previous release's application and
scanner approval artifacts were refreshed and present. Both also succeeded for
the current branch's receipt-only head, `ee54ce006e4439b1665ad22860b0a282badf2784`;
its product code is unchanged from
`3fd277a75b3f98f619f2f04dc2cdb4a762640bf5`.

| Step | Verdict | Evidence |
| --- | --- | --- |
| 1. Wait for exact-source approvals | PASS | Previous release `305e1e7ebe4885846394e0548121612a005c1fed`: [application run 48814741445](https://github.com/elewa-git/opencrane-new/actions/runs/48814741445) and [scanner run 48814746961](https://github.com/elewa-git/opencrane-new/actions/runs/48814746961) succeeded with artifacts. Branch head `ee54ce006e4439b1665ad22860b0a282badf2784`: [application run 48820261603](https://github.com/elewa-git/opencrane-new/actions/runs/48820261603) and [scanner run 48820268283](https://github.com/elewa-git/opencrane-new/actions/runs/48820268283) succeeded with artifacts. The earlier `3fd277a75` approvals also remained present when checked. |
| 2. Install previous release on slot 1 | FAIL | A fresh worktree at `305e1e7` claimed slot 1 and `package-prepare --id 1` completed. `package-up --id 1` was invoked without the generated values file and refused with the exact public message: `Package command refused; check pins, named secrets and slot ownership`. No package was installed. |
| 3. Run guarded update | NOT RUN | The previous-release package was not installed. |
| 4. Check readiness, `/chat`, stand-in turn and environment match | NOT RUN | No package deployment was created. |
| 5. Record rollback-impossible refusal and retry update | NOT RUN | The update command was not reached. |
| 6. Remove package and release slot 1 | PASS | `package-down --id 1` and `down.sh --id 1` completed. `status --id 1` reported `free`. |

The first two slot-1 claim attempts stopped before claiming because the fresh
worktree lacked dependencies matching the old release. A lockfile install fixed
that tooling issue, and the next `claim.sh --id 1` succeeded. Package preparation
then completed. The package-up command needs the generated `package-values.json`
passed with `--values`; that corrected installation attempt was not made.

During diagnosis, a helper read the default owner stack directory because it was
run without `DEV_STACK_ID=1`. It listed filenames and passed the owner's
`failure.log` through the sanitiser, which emitted `Error: Unknown stack action`.
No owner command or port 44200 connection was made, and no secret value was
printed. This crossed the owner-stack boundary, so the live journey stopped.
No slot 2 command, forwarder or private file was accessed.

The update duration was **not run**. Models restarts were **0**; no package
deployment was created. No update settings, `/chat` check, stand-in reply or
environment comparison are claimed. Slot 1 is free.

## What the source checks prove

The failing-test commit for this repair round is `549838a87`. Tests reproduced the
missing server settings, publication before refusal and misleading scanner-refresh
instruction before their fixes were applied. The earlier failing-test commit was
`66d75bbcc`.

| Finding | Repair and evidence |
| --- | --- |
| Live proof | FAIL at previous-release package installation. Fresh approvals and package preparation succeeded, but `package-up` lacked its generated values-file argument. No update ran. |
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
