# Scanner refresh on a fresh install

Journey on a fresh dev stack: PARTIAL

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
