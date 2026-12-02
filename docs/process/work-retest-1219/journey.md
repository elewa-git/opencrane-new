# Slide deck request re-test

Date: 2 December 2026. **Journey: FAIL. The interruption reproduced.**
Slice 1 of 1; limits: 6 agent-hours and 2 rework rounds. No product files changed.
The remaining attempts stopped after the first failed turn, as instructed.

## Fresh installation

- Source: `9de885b0ba56a5f046366b84a9f4a5e7c8f6f9cf`.
- Application approval: [46803848889](https://github.com/elewa-git/opencrane-new/actions/runs/46803848889).
  Scanner approval: [46803848806](https://github.com/elewa-git/opencrane-new/actions/runs/46803848806).
  Both artifact sets were present and unexpired before preparation.
- PASS: slot 1 became free, its package namespace was absent, and load stayed
  below 6 for five minutes, from 06:52:42 to 06:57:42 UTC. Checks ran every 30 seconds.
  The live pilot in slot 2 was excluded and left alone.
- PASS: claimed slot 1 explicitly; prepared a new package namespace and claims,
  created private secrets, installed the approved package and checked ownership.
  Packaged preparation and installation were used instead of Compose startup.
- Used `DEV_STACK_ID=1` for stack commands and browser invocations, and `--id 1`
  for stack commands. Used the private values file once per command.
- Used the documented `OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366`
  exception. The installer logged the swap and crash-reporting findings.
  Unset the fleet marker only for the real-provider secret preparation and install
  commands. Provider credentials were supplied through the existing setup helper.
- PASS: a new member accepted an invitation, saved all four survey answers,
  approved the persona naming Aster and completed welcome onboarding.
  The provider used the real model. Daily/monthly limits were 2,000/20,000 cents.

## Requested journey

Sent exactly `make a short slide deck introducing yourself` once in a new session.
The turn started at 07:09:41 UTC and failed at 07:10:30 UTC. The page showed 53 seconds.

| Attempt | Verdict | Observation |
| --- | --- | --- |
| Round 1, 1280 px | FAIL | Reply failed; partial reply kept; no file. |
| Round 1, 390 px | NOT RUN | Stopped after reproduction. |
| Round 2, 1280 px | NOT RUN | Stopped after reproduction. |
| Round 2, 390 px | NOT RUN | Stopped after reproduction. |
| Open produced deck in Files | NOT RUN | Files contained zero files; workspace was empty. |

The assistant said: “I’ll make a short deck introducing Aster, what I can help
with, and how we can work together.” It did not deliver a deck.

Final page status: **Reply did not complete · partial reply kept**.
Expanded failure detail: **Failed · Run interrupted**.
Saved event: `agent.turn_failed`, reason `model_error`.
Turn: `4efb6653-1d54-44be-b980-3fb43de957b1`.
Conversation: `26e66c51-caee-40c3-af26-74bb898fe07c`.

| Command, UTC | Exit | Saved message |
| --- | --- | --- |
| 1, 07:09:48 | 127 | The program is not installed on the computer |
| 2, 07:09:52 | 0 | Completed |
| 3, 07:09:56 | 1 | Failed (exit code 1) |

The saved feed contains command digests and exit codes, without command text or
stdout/stderr. No command previews appeared in the expanded details. Exact program
names and underlying error output could not be recovered. The cause is unproven.
The [small result file](results.json) preserves each command digest.

Screenshots: [failed reply, 1280 px](failed-reply-detail-1280.png),
[same saved failure, 390 px](failed-reply-detail-390.png),
[empty Files, 1280 px](failed-files-1280.png),
[same empty Files, 390 px](failed-files-390.png),
[command 1](failed-command-1.png) and [command 3](failed-command-3.png).
The 390 px images are read-only inspections of the failed desktop turn;
they do not qualify a separate mobile prompt attempt.

## Spending and cleanup

Total charged: **5 euro cents**: 1 cent for setup and 4 cents for the failed request.
The final budget read still showed **14 cents reserved**. Release of those holds
was not observed; it must not be reported as passing.

PASS: saved 25 sanitised service logs before teardown. Package removal and
`down.sh --id 1` exited zero. The owned loopback forwarder stopped, the package
namespace was absent, and slot 1 reported `free`. Restored `work/retest-1219`.
No further prompts, fixes or product changes followed reproduction.

## Checks and run notes

PASS: full typecheck, event catalogue (179 types), Knip (two configuration hints),
Markdown lint, changelog lint, public privacy and secret scan.
NOT RUN: changed-code ESLint and unit tests; no code changed. No full root suite ran.
Checks used `nice -n 10`.

Before the journey, package preparation refused because the receipt branch did
not match the approvals' `main` branch. Preserved `package-prepare-failure.log`
and removed the empty owned namespace. Preparation then passed on `main` at the
same commit, without moving either branch. An install invocation also exited 2
with `Unknown dev stack option`; correcting the argument to `--values` allowed
installation. The initial status check failed with `ERR_MODULE_NOT_FOUND` for
`minio` before the worktree's declared dependencies were installed.

Raw evidence stays outside Git: `slot-wait.log`, `package-up-corrected.log`,
`slide-journey.log`, `slide-result.json`, `failed-turn-feed.json`,
`spending-final.json`, `workspace-files.log` and the sanitised service logs.
Only this receipt, small result JSON and PNG screenshots are committed.

Keep #1219 open: the requested reply still ends in the reported interruption.
