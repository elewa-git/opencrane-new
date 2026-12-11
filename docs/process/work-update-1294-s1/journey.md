# Packaged in-place update repair

Journey on a fresh dev stack: NOT RUN

## Live work still needed

This task is a fleet task. `requirePilotOperator` refuses a fleet marker, including
an empty marker, before reading an installation. This repair round did not run a
live update, claim a stack or remove that marker. No pilot files, owner services or
Tailscale settings were accessed. The orchestrator will arrange an operator run on
slot 1 after this round. That run remains a landing requirement.

| Required live condition | Verdict |
| --- | --- |
| Fresh secondary stack and previous-release installation | NOT RUN |
| Guarded update without hand changes | NOT RUN |
| Models container remains Ready and `/chat` returns HTTP 200 | NOT RUN |
| Browser journey and screenshots at 1280 px and 390 px | NOT RUN |
| Installed-scanner expiry refusal on a running package | NOT RUN |

No browser ran and no provider request was made. Cost: zero euro cents. No teardown
was needed because no stack was claimed. The original guard check is recorded in
`journey-guard.log`; it proves refusal, not a successful update.

## What the source checks prove

The failing-test commit for this repair round is `549838a87`. Tests reproduced the
missing server settings, publication before refusal and misleading scanner-refresh
instruction before their fixes were applied. The earlier failing-test commit was
`66d75bbcc`.

| Finding | Repair and evidence |
| --- | --- |
| Live proof | NOT RUN. Reserved for the operator run described above. |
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
| Live operator journey | NOT RUN | Requires the operator run on slot 1 |

The normal ESLint configuration excludes infrastructure. The supplemental check uses
the installed rules with the repository's complexity, size and parameter limits.
It reports the existing findings separately instead of calling the whole files clean.
No lint limit or repository configuration was raised or disabled.

All tests, typechecks and lint commands use `nice -n 10`. No full root test suite or
local fleet batch ran. No dependency was added. Both package guides describe the
current settings and recovery rules. Raw logs stay outside the repository; only safe
summaries and filenames appear here.
