# Scanner refresh on a fresh install

Journey on a fresh dev stack: PASS

## Fresh packaged run after the final rebase on 29 November 2026

Journey on a fresh dev stack: PASS

The tested product commit is `82a255e99cf1ba4b0b623e6b80dd84719f4cb2e8`.
The branch was rebased onto `7b971a0c7`, and the rebase finished.
[Application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46274875890),
[starting scanner](https://github.com/elewa-git/opencrane-new/actions/runs/46274878581),
[replacement scanner](https://github.com/elewa-git/opencrane-new/actions/runs/46275057093).

Slot 1 was claimed at 15:24 UTC after five continuous minutes with the one-minute
load below six. The watcher sampled the free slot and load every 30 seconds.
It kept waiting through busy and high-load samples. The pilot slot was excluded.
The package created a new namespace and eight new volume claims.

The run used `claim.sh --id 1`, `run.sh package-prepare --id 1`, the private
preparation command, `run.sh package-up --id 1`, `run.sh package-check --id 1`
and the package forwarder. Package-up used the documented host exception
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366`. The free stand-in model
was selected. Real-provider spending was 0 euro cents.

| Step | Verdict | Observation |
| --- | --- | --- |
| Fresh package and ownership check | PASS | The package became Ready with new storage. |
| Upload before the swap at 1280 px | PASS | HTTP 201 and Ready. [Screenshot](screenshots/upload-82a255e99-before-1280.png). |
| Upload before the swap at 390 px | PASS | HTTP 201 and Ready. [Screenshot](screenshots/upload-82a255e99-before-390.png). |
| Refuse a mismatched image | PASS | The Ready scanner, Deployment generation, approval-file version and server stayed in place. |
| Refresh through the shipped host timer | PASS | The midnight/noon timer ran its service, which returned success and exit status 0. The newer approved scanner became Ready. |
| Serving image and approval | PASS | The engine, database copy and manifest matched the replacement CI approval. Exactly one approved hash remained. The Ready server pod stayed the same. |
| Upload after the swap at 1280 px | PASS | HTTP 201 and Ready. [Screenshot](screenshots/upload-82a255e99-after-1280.png). |
| Upload after the swap at 390 px | PASS | HTTP 201 and Ready. [Screenshot](screenshots/upload-82a255e99-after-390.png). |
| Save logs and tear down | PASS | Logs were saved before package-down and down. Slot 1 reported free at 15:39 UTC. Its timer was disabled and its service stopped. |
| Live expiry and superseding-rollout refusals | NOT RUN | Controlled-clock and race tests passed in source. |
| Migrate an expired live pilot | NOT RUN | The update guard passed its source tests. The live pilot was not touched. |
| Interrupt and recover a replacement in this run | NOT RUN | The earlier live recovery proof remains below. |

The virus-list check advanced from 14:49:22 UTC to 14:51:19 UTC. The scanner and
server records were checked against the downloaded approval. All four screenshots
were inspected before publication. The [small result file](result-82a255e99.json)
records the image hashes, run IDs, upload counts and released slot.

Raw evidence remains outside the repository: `wait-package.log`, `package-up.log`,
`browser-before.log`, `browser-after.log`, `timer-last-result.log`,
`timer-journal.log`, `snapshot-before.json` and `snapshot-after.json`.

## Earlier ordinary-stack startup attempt on 29 November 2026

Ordinary dev-stack startup: FAIL

An earlier claim started `up.sh --fresh --id 1` on `87a51f826`, before the final
rebase. The website became ready. The built-in browser check then timed out while
submitting its Sign out form. Startup and service logs were retained before teardown.
The reused journey harness stopped the first down command after 55 seconds.
The guarded `down.sh --id 1` command then completed, and slot 1 reported free at
14:41 UTC. The raw failure is in `ordinary-startup-last-error.log`.
This ordinary-startup check was not repeated after the final rebase.

## Update guard and refusal checks on 29 November 2026

Source checks: PASS. The branch was rebased onto `7b971a0c7`, and the rebase
finished. The changed suites passed twice: 134 focused Vitest tests and 48 pilot
update tests. Typecheck, the 175-event catalogue, Knip, changed-file ESLint,
changelog, Markdown and README checks passed. Tests, lint and typechecks used
`nice -n 10`. The repository ESLint configuration excludes infrastructure;
those files were checked through their tests and infrastructure typecheck.

Each scanner refusal now has an independent proof. The alternate Secret returns
a matching release, so the fixture cannot refuse on the guard's behalf. Both
replicas in the busy-scanner fixture belong to the observed generation. Removing
either production guard made its test fail. The inline object builders now use
named values.

The update test first failed because the installed approval had expired. Its
fixtures now use the real scanner approval reader and real Helm rendering.
The update allows expiry only after all other installed approval checks pass,
and only with a fresh target scanner and the required approval-file mount and
split Secret sources. It checks the target again after the computer build.
Malformed installed evidence, stale or missing target approval, the older layout,
active backups, wrong cluster or slot, missing application approval and fleet
execution still refuse before Helm changes. Rollback still refuses an expired
scanner and keeps the maintenance lock if recovery cannot be confirmed.
Removing the expiry-only condition, target freshness check or layout check made
the corresponding refusal tests fail.

The rebase also left the computer publisher calling a removed helper. A new test
failed with that undefined call before the publisher was switched to the shared
registry helper. Both changed test suites passed with the fix in place.
The first CI attempt failed because the package test fixture did not copy the
new scanner-update helper. The existing refusal test reproduced that missing
import before the file list was fixed. The two import-copy tests then passed
twice. The same refusal case passed with the complete fixture.
CI passed all required jobs, all four test shards and `ci-ok` on the tested product
commit. [CI run](https://github.com/elewa-git/opencrane-new/actions/runs/46274843249).

The live pilot was not touched. Live migration from an expired installation,
live expiry and superseding-rollout refusals remain NOT RUN.

## Fresh packaged run on 29 November 2026

The remaining post-swap uploads passed at both browser widths: HTTP 201 and Ready
at 1280 and 390 px. Together with the earlier before-swap and recovery checks,
this completes the scanner refresh upload journey. The first browser entry check
in this run failed before reaching the before-swap uploads; those steps were not
repeated. Live expiry and superseding-rollout refusals remain NOT RUN.

The branch was rebased onto `a5b515b30` and the rebase finished. The code and test
commit is `36721a242`. The fresh package used its last approved application commit,
`e6fd66e22`. Later commits change tests and documentation.
[Application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46250353648),
[starting scanner](https://github.com/elewa-git/opencrane-new/actions/runs/46250356146),
[replacement scanner](https://github.com/elewa-git/opencrane-new/actions/runs/46252011280).

Slot 1 was claimed at 11:40 UTC after five minutes with the one-minute load below
six. An earlier claim lost the slot lock to another process. The watcher kept
waiting until the slot was free and the load rule passed again. The pilot slot
was excluded throughout.

The run used `claim.sh --id 1`, `run.sh package-prepare --id 1`, the package's
private preparation command, `run.sh package-up --id 1`, the package check and
forwarder. It created a new Kubernetes namespace and eight new volume claims. Package-up
used the documented development-host exception
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366`.

| Step | Verdict | Observation |
| --- | --- | --- |
| Fresh package and package check | PASS | The approved package became Ready with new storage. |
| First browser entry | FAIL | The old helper waited for an Open workspace link after the app had redirected away from sign-in. |
| Before-swap uploads at 1280 and 390 px | NOT RUN | The first browser check stopped before either upload. The 27 November proof remains below. |
| Refuse a mismatched image | PASS | The command exited 1. The Ready scanner, Deployment generation, approval file version and server stayed in place. |
| Refresh from the host timer | PASS | The installed timer showed midnight and noon UTC. Its service exited 0 and reported the newer approved scanner Ready. |
| Upload after the swap at 1280 px | PASS | The browser followed the current workspace entry. The upload returned HTTP 201 and showed Ready. [Screenshot](screenshots/upload-2026-11-29-after-1280.png). |
| Upload after the swap at 390 px | PASS | The upload returned HTTP 201 and showed Ready. [Screenshot](screenshots/upload-2026-11-29-after-390.png). |
| Serving scanner and server | PASS | The scanner matched the replacement image and manifest, with one approved hash. The Ready server pod stayed the same. |
| Interrupt and recover a replacement | NOT RUN | This continuation repeated the outstanding upload path. The scanner refresh, recovery and workload code matches the 27 November run. Its live recovery proof remains below. |
| Tear down and restore the branch | PASS | Service logs were saved before teardown. Package-down and down passed. Slot 1 reported free at 11:51 UTC and the branch returned to its code and test commit. |

The virus-list check advanced from 10:03:30 UTC to 10:23:17 UTC on 29 November.
The timer harness now reads its calendar timestamp as text. It no longer treats
a formatted duration as an integer. The post-swap browser helper follows the
current workspace entry and handles the offered Skip welcome setup action.
The HTTP 201 and Ready assertions remain unchanged. Both new screenshots were
inspected for private information before publication.

All local gates passed. Every changed test file has two passing runs after its
fix. These include 168 focused Vitest cases, 302 installer cases, 41 chart helper
cases and 281 chart comparison cases. The remaining installer fixtures also
passed twice. Full typecheck, the 175-event catalogue, Knip, changed-file ESLint,
Markdown, README limits and changelog checks passed. Tests, lint and typechecks
ran with `nice -n 10`. Infrastructure files remain excluded by the repository's
ESLint configuration. Public privacy and secret scans passed before each push.
GitHub CI passed all checks and all four test shards on `36721a242`.
[CI run](https://github.com/elewa-git/opencrane-new/actions/runs/46254307727).

A shared test fixture was missing scanner files after the rebase. The chart tests
now wait for JavaScript modules to load and keep Node's default assertion function.
The test for unsafe credentials sets and checks its temporary file's permissions
before testing refusal. Removing a repeated installer limitation made the README
size check pass. Existing approval, access and file destination checks remain in place.

The load and slot samples are in `wait-for-slot.log`. Timer evidence is in
`timer-last-result.log`, `timer-journal.log` and `package-events.log`. Browser
results are in `browser-before.log` and `browser-after.log`. Raw logs and captures
remain outside the repository.

## Fresh packaged run on 27 November 2026

Slot 1 was claimed at 02:39 UTC after five minutes with a one-minute load below
six. The draft PR was at `e106fd54a`. Its last approved product commit,
`7acb49a90`, supplied the package for a new namespace and six new volume
claims. Package-up used the documented local swap exception
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366`.
[Application approval](https://github.com/elewa-git/opencrane-new/actions/runs/45904823967),
[starting scanner](https://github.com/elewa-git/opencrane-new/actions/runs/45904824008),
[replacement scanner](https://github.com/elewa-git/opencrane-new/actions/runs/45925947566).

| Step | Verdict | Observation |
| --- | --- | --- |
| Fresh package and first uploads | PASS | Both browser widths returned HTTP 201 and showed the PDF as Ready. [1280 px](screenshots/upload-2026-11-27-before-1280.png), [390 px](screenshots/upload-2026-11-27-before-390.png). |
| Refuse a mismatched image | PASS | The command exited 1. The Ready scanner pod, Deployment generation and approval file version stayed in place. |
| Recover an interrupted refresh | PASS | A temporary pod quota held the replacement during rollout. Stopping the refresh left both approvals saved and the old scanner Ready. The next refresh restored the exact starting approval list and reported that it had restored the previous pins. |
| Refresh from the host timer | PASS | The installed timer showed midnight and noon UTC. A temporary slot-1 trigger ran the shipped service, which exited 0 and reported the newer approved scanner Ready. Kubernetes recorded pulling the digest from that approval. |
| Read the timer trigger time in the journey harness | FAIL | After the service finished, the harness tried to read a formatted duration as an integer and entered teardown. |
| Upload after the swap at 1280 and 390 px | NOT RUN | Teardown began before the next browser check and the post-refresh snapshot. |
| Tear down | PASS | Startup and service logs were saved before teardown. Slot 1 reported free at 02:53 UTC, and the worktree returned to the draft PR head. |

The virus-list check advanced from 26 November at 22:27 UTC to 27 November at
02:02 UTC. The timer and image evidence is in `timer-last-result.log`,
`timer-journal.log` and `package-events.log`. The harness error is in
`unattended-refresh.log`. The slot and load samples are in
`wait-for-slot.log`.

CI at `e106fd54a` failed during realtime replica fixture cleanup after the test
recorded the expected access refusal. The same suite passed on the same product
code in the preceding CI run. The cleanup failure is classified as an
unrelated flake. [Failed CI](https://github.com/elewa-git/opencrane-new/actions/runs/45913982399),
[preceding CI](https://github.com/elewa-git/opencrane-new/actions/runs/45905920126).

## Fresh packaged run on 26 November 2026

Two fresh slot-1 Helm installs used product commit `7acb49a90b2146381a0bc98ae2641ccf7cd473d0`.
Each started after five minutes below the one-minute load limit. Both created
a fresh namespace and claims. Package-up used the documented local swap exception
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366`. The approved artifacts
were still available at installation.
[Application approval](https://github.com/elewa-git/opencrane-new/actions/runs/45904823967),
[starting scanner](https://github.com/elewa-git/opencrane-new/actions/runs/45904824008),
[replacement scanner](https://github.com/elewa-git/opencrane-new/actions/runs/45904989776).

| Step | Verdict | Observation |
| --- | --- | --- |
| Fresh package and upload before refresh | PASS | Both browser widths returned HTTP 201 and showed Ready on the source under test. [1280 px](screenshots/upload-before-1280.png), [390 px](screenshots/upload-before-390.png). |
| Refuse a mismatched image | PASS | The command exited 1 and left the Ready scanner, its generation and the approval file version in place. |
| Interrupt and recover a replacement | PARTIAL | The replacement reached the Kubernetes rollout wait. The host rejected the test signal command. A separate host test confirmed the systemd stop command works. |
| Refuse uploads during a scanner outage | NOT RUN | This step follows interruption recovery. The 24-hour expiry and upload refusals passed in source tests. |
| Refresh from the host timer | NOT RUN | The host timer started a disposable service and reported its exit status in a separate test. The timed refresh of the installed package was not reached. |
| Upload after the timer refresh | NOT RUN | This step follows the timed refresh. |
| Refuse a superseded rollout | NOT RUN | The superseding-race fixtures passed in source tests. |
| Tear down | PASS | Logs were saved before package-down and down. Both attempts left slot 1 free. |

The first test stopped after counting a server pod that was shutting down after
startup. The repeat checked the Ready server and the scanner’s generation and
approval file version. It reached the rollout and stopped when the host rejected
the signal command. The startup and service logs from both attempts were kept
privately. The other pilot slot was excluded throughout.

The host did not stay below the load limit for another five minutes in time to
start and tear down a fresh package within the two-hour window.

## Source checks

These checks ran on 26 November. The current checks are recorded above.

- Both runs passed 167 focused Vitest tests and 437 package and claim tests.
  The strengthened scanner suite also passed twice. Altering 29 guards or file
  mappings made the matching assertions fail.
- Typecheck, the event catalogue, Knip, changed-file ESLint, Markdown,
  changelog, public privacy and the secret scan passed. The repository ESLint
  configuration excludes infrastructure files. Infrastructure syntax and package
  tests ran separately.
- GitHub CI passed lint and all four test shards on the source and test tip.
  [CI run](https://github.com/elewa-git/opencrane-new/actions/runs/45905920126).

## Earlier manual journey

The original manual journey passed on product commit `bda841ca8`. It proved
uploads before and after a manual scanner replacement and a mismatched pin
refusal. The browser screenshots for its successful post-refresh uploads are
[1280 px](screenshots/upload-after-1280.png) and [390 px](screenshots/upload-after-390.png).
