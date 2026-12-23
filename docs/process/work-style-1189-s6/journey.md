# Shared library and worker style cleanup

Journey on a fresh dev stack: PASS

The checked product commit is `10f378883f1d3a4c654b4ccd05475f2c34f3e0a1`.
The final receipt commit adds documents and pictures only. Image approvals and
live checks apply to that product commit. Date: 29 November 2026. Node 22.23.3.
The [result counts](result.json) record the checks.

## Fresh installation and cleanup

Slot 1 stayed free during the wait. The final 11 load samples stayed below 6 for
325 seconds, with a maximum of 5.854. The live pilot in slot 2 was excluded.
There was no other package stack. A final check found slot 1 free and load 2.396.
Every stack command used `DEV_STACK_ID=1` and `--id 1`. The sign-in key was given
by path only. No pilot command or Tailscale Serve change was made.

`infra/dev-stack/up.sh --fresh --id 1` reached Stack ready. Startup, CORE and the
loopback check produced 37 passing checkpoints. Website readiness took 52.423
seconds. Playwright ran at 1280 and 390 px. The status check showed 14 running
processes, seven Compose containers and five healthy endpoints.

The runner copied all eight selected pictures and 16 service logs before calling
`infra/dev-stack/down.sh --id 1`. The enclosing runner then ended with signal 143
before saving its final exit record. That runner result is PARTIAL. The first
teardown command's exit code was not captured. A separate status check exited 0
and reported free, with no slot-1 containers remaining. A separate, idempotent
`down.sh --id 1` and the following status command both exited 0 and reported free.
Cleanup is complete.

## What the person did

1. The owner and member signed in through Zitadel in separate browser contexts.
   Wrong-organisation, expired-session and hostile sign-out checks passed.
2. The member sent messages at both widths. Replies streamed, survived reload
   and appeared once. Stop kept the partial reply after reload.
3. The member uploaded a PDF and asked for its project code. Scanning, text
   extraction, the Willow-47 answer, reload and PDF, text and image previews passed.
   EICAR files, unsupported types and oversized files were refused. The existing
   driver used one upload retry per width and no preview retry. No retry changed.
4. The person opened the computer view. Assistant replies and access removal
   passed at both widths. Suspension, wake-up and Pod replacement kept the disk.
5. Another member and the owner could not read private action history. The owner
   could read organisation changes without private chat text. Checks for private
   text in process and model logs passed.
6. The owner saved paying-group and assistant monthly limits at both widths.
   Over-limit calls were refused and stayed refused after reload.
7. Sign-out, the next credential check, token privacy, member replay and catalogue
   replay passed. The browser closed before the read tables were rebuilt.

The optional long-chat approval journey and the separate group and ownership
journeys were NOT RUN. Default CORE skips them. A packaged browser installation
and real VM bootstrap/reboot were NOT RUN. This slice requires fresh CORE.

## Pictures

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Reply, reload and Stop | [Desktop chat](workspace-1280.png) | [Phone chat](workspace-390.png) |
| File ready | [Desktop file](upload-ready-1280.png) | [Phone file](upload-ready-390.png) |
| PDF answer | [Desktop answer](upload-1280.png) | [Phone answer](upload-390.png) |
| Monthly-limit refusal after reload | [Desktop refusal](budget-refusal-1280.png) | [Phone refusal](budget-refusal-390.png) |

All eight pictures were inspected for credentials, private paths and email
addresses. They contain generated test data. CORE also changed 19 earlier receipt
files and wrote two new pictures there. Their copies were saved privately before
the tracked originals were restored and the two new files removed from those
folders. Raw logs stay on the box only.

## Source checks

| Check | Result |
| --- | --- |
| First focused Vitest run | PASS: 189 tests in 15 files |
| Logging and watcher run | PASS: 19 tests in three files |
| Broad library, worker and script run | PASS: 1,761 tests in 94 files |
| Second focused run and package suite | PASS: 468 tests in 38 files, including 260 package tests |
| VM checks before and after guard cleanup | PASS: 33 tests each time |
| CI script checks on repeated runs | PASS: nine tests each time |
| Package website and image-approval contracts | PASS: 36 tests in four files |
| Full typecheck and final ops typecheck | PASS |
| Event catalogue | PASS: 175 event types agree |
| Changed-file ESLint | PASS: 18 files under the repository rules, no warnings |
| Scanner JavaScript ESLint | PASS: three files under recommended Node rules, no warnings |
| VM ShellCheck | PASS |
| Knip | PASS; two existing configuration hints |
| Whole-stream reads | PASS: 305 known reads and five rebuild reads; no new read |
| Lint debt and README structure | PASS |
| Markdown, changelog, public privacy and secret checks | PASS |

The repository excludes infrastructure from ESLint. The three scanner files were
also checked explicitly with the installed recommended JavaScript rules and Node
globals, using a temporary configuration outside the repository. All tests, lint
and typechecks ran under `nice -n 10`. No full root test suite was started.

No test source changed. Existing tests pin the behaviour; this mechanical cleanup
adds no behaviour or bug fix needing a new failing regression test. No independent
review was run by this builder. Full PR CI remains for the draft pull request.

[Application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46208286285)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46208289074)
passed for the product commit. Both approval artifacts and both image artifacts
were present and unexpired before the claim.

## Code cleanup and work log

- Installed this worktree's dependencies and linked the pinned tools.
- Checked the date window and open PRs, then chose unshared files.
- Reused event validation, logging and existing types. Named inputs and callbacks,
  separated parsing steps and expanded branches. Moved the leadership monitor
  into a small function to keep its caller within 80 counted lines. Removed the
  inline definitions those named forms replace. No size limit was raised.
- Passed the source gates, obtained image approvals, ran fresh CORE, copied the
  evidence and confirmed slot 1 was free. The worktree remains for review.

The source diff has 784 added plus deleted shipped-code lines across 22 code
files. No dependency, event, public API, timeout or retry rule changes.
Package responsibilities and connections are unchanged. The VM guide now explains
its existing checks in plainer words and shows its parent tools folder.

The [scope list](scope.json) records the date window, skipped shared files and
other files left for follow-up. It does not claim that every unchanged file needs
repair. Test helpers and fixtures remain for their listed later slice.

Private raw files include `startup.log`, `status-after-core.log`, `teardown.log`,
`teardown-final.log`, `status-after-down-confirmed.log`, `load-wait.log`,
`package-tests-first.log`, `tests-second-and-package.log` and `vm-after.log`.
