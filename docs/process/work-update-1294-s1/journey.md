# Packaged in-place update repair

Live operator journey on secondary slot 1: **FAIL**.

## Latest operator run on 11 December 2026

Live evidence: **FAIL**. Approval checks passed, but the slot-1 claim was refused
while another worktree was starting its stack. This run did not own slot 1,
install a package, run an update or make a model call. It did not stop or remove
the other run. This is an operator scheduling blocker, not an installation or
update failure.

The requested branch head was `e31a06e3a2b001ca89e8751cb08017952f30d344`.
Only the two receipt files differ from approved product commit
`3fd277a75b3f98f619f2f04dc2cdb4a762640bf5`. The new detached proof worktree
was at previous release `305e1e7ebe4885846394e0548121612a005c1fed`.
Its lockfile dependency installation passed. The generated stack directory was
printed and checked to end in `dev-stack-1` before the claim command.

| Step | Verdict | Evidence |
| --- | --- | --- |
| 1. Check exact-source approvals | PASS | Previous release: [application run 48814741445](https://github.com/elewa-git/opencrane-new/actions/runs/48814741445) and [scanner run 48814746961](https://github.com/elewa-git/opencrane-new/actions/runs/48814746961) succeeded. Both approval and image artifacts were present and unexpired. Approved product commit: [application run 48809127221](https://github.com/elewa-git/opencrane-new/actions/runs/48809127221) and [scanner run 48809133078](https://github.com/elewa-git/opencrane-new/actions/runs/48809133078) succeeded with both artifacts present. The later receipt-only commit `ee54ce006` also retained both approvals and images. |
| 2. Install previous release on slot 1 | FAIL | `claim.sh --id 1` returned exit 1 because the slot-1 lock was held by `catalogue-1296-s1`, running `up --fresh`. This run did not claim the slot. Package preparation, private settings preparation and installation were NOT RUN. |
| 3. Run guarded update | NOT RUN | The previous-release package was not installed by this run. A separate checkout constraint also needs an operator decision, described below. |
| 4. Check readiness, `/chat`, stand-in turn and environments | NOT RUN | Helpers were prepared outside the repository and passed syntax checks. They were not executed against the occupied slot. No browser screenshots or live environment comparisons are claimed. |
| 5. Record scanner refusal and successful update | NOT RUN | No update command ran. Neither a live scanner refusal nor a successful update is claimed. |
| 6. Tear down and confirm slot free | NOT RUN | This run had no claim or package to remove. The slot was still occupied by the other run at the final observation, so it was not reported free. No teardown command was issued against that run. |

The approval helper also requires a named checkout: `approvalSource` in
`infra/clamav/ci-approval.mjs` reads `git branch --show-current` and refuses an
empty result. The proof worktree is detached, as instructed, so its branch name
is empty. This prevents approved package preparation even after slot 1 becomes
free. The operator was asked whether attaching the existing approved branches
was allowed; no answer had arrived when this receipt was written. No branch
attachment, approval bypass or product change was made. No local `main` ref was
moved, and the release branch was retained.

A queued slot-1 status command was stopped before it acquired the lock. Only
this run's queued process was stopped. The occupying process was left alone.
The slot lock and its holder were checked without reading the other stack's
private settings. Slot 2, its forwarder and private files, the owner stack and
port 44200 were untouched. Every shell exported `DEV_STACK_ID=1`; every stack
command explicitly selected `--id 1`. No key, token, password or client secret
was printed. No root test suite or fleet batch ran.

Update duration: **NOT RUN**. Models restarts: **NOT RUN** (expected 0).
No models container was created or inspected by this run. The intended model
was the qualification stand-in; real model calls and model spend were zero.

[CI run 48822547556](https://github.com/elewa-git/opencrane-new/actions/runs/48822547556)
passed for requested receipt head `e31a06e3a`. This does not turn the live journey
into a PASS. The independent review's live operator gate remains open.

## Earlier operator runs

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
| Live proof | FAIL. Exact-source approvals are available, but the latest slot-1 claim was refused because another run occupied the slot. The detached checkout also needs an operator decision because approval fetching requires a named branch. No update ran. |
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
| Live operator journey | FAIL | Latest slot-1 claim refused while another run held the lock; update and health checks NOT RUN. Old and target approvals are available. |

The normal ESLint configuration excludes infrastructure. The supplemental check uses
the installed rules with the repository's complexity, size and parameter limits.
It reports the existing findings separately instead of calling the whole files clean.
No lint limit or repository configuration was raised or disabled.

All tests, typechecks and lint commands use `nice -n 10`. No full root test suite or
local fleet batch ran. No dependency was added. Both package guides describe the
current settings and recovery rules. Raw logs stay outside the repository; only safe
summaries and filenames appear here.
