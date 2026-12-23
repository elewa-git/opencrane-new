# Test helper style check

Journey on a fresh dev stack: PASS

The checked source commit is `ecba9dc88a37fc0324dc10db1d5d056b91b727d5`.
The final receipt commit adds documents and pictures only. CI, image approvals
and the fresh product checks apply to that source commit.
Date: 29 November 2026. Node 22.23.3.

## Fresh installation

Slot 1 stayed free, no competing package stack was running, and the one-minute
load stayed below 6 for 329.8 seconds before the claim. Twelve samples had a
maximum load of 5.52. Earlier samples reset the counter when load rose above 6.
Another startup held the slot earlier; the next local test batches waited for it.
The live pilot in slot 2 was excluded. Every stack command used `DEV_STACK_ID=1`
and `--id 1`. The existing sign-in key was supplied by path only.

`up.sh --fresh --id 1` exited 0. Startup and CORE produced 37 passing checkpoints.
Playwright used real signed-in browser contexts at 1280 and 390 px. Status exited
0 and showed 14 running processes, seven Compose containers and five healthy
endpoints. The [result counts](result.json) record the checks.

All eight selected pictures and 16 service logs were copied before teardown.
`down.sh --id 1` exited 0. The next status check exited 0 and reported `free`.
Slot 1 is released. The worktree remains available for review.

## What the person did

1. The owner and member signed in through Zitadel in separate browser contexts.
   Wrong-organisation, expired-session and hostile sign-out checks passed.
2. The member sent messages at both widths. Replies streamed, survived reload
   and appeared once. Stop kept the partial reply after reload.
3. The member uploaded a PDF and asked for its project code. Scanning, text
   extraction, the Willow-47 answer, reload and PDF, text and image previews passed.
   EICAR files, unsupported types and oversized files were refused. The existing
   driver used one upload retry per width and no preview retry.
4. The person opened the computer view. Replies, removal, suspension, wake-up and
   Pod replacement passed. The computer kept its disk.
5. Another member and the owner could not read private action history. The owner
   could read organisation changes without private chat text. Checks for private
   text in process and model logs passed at both widths.
6. The owner saved paying-group and assistant monthly limits at both widths.
   Over-limit calls were refused without a reservation and stayed refused after reload.
7. Sign-out, the next credential check, token privacy, member replay and catalogue
   replay passed. The browser closed before the read tables were rebuilt.

The optional long-chat approval, separate group and ownership journeys were
NOT RUN. Default CORE skips them. A packaged browser installation was NOT RUN;
this slice requires fresh CORE.

## Pictures

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Reply, reload and Stop | [Desktop chat](workspace-1280.png) | [Phone chat](workspace-390.png) |
| File ready | [Desktop file](upload-ready-1280.png) | [Phone file](upload-ready-390.png) |
| PDF answer | [Desktop answer](upload-1280.png) | [Phone answer](upload-390.png) |
| Monthly-limit refusal after reload | [Desktop refusal](budget-refusal-1280.png) | [Phone refusal](budget-refusal-390.png) |

The pictures contain generated test data. All eight were checked for credentials,
private paths and email addresses. CORE also changed older receipt files.
Nineteen tracked originals were restored after private copies were saved; two new
raw captures were moved to private storage. Raw logs stay on the box only.

## Source checks

| Check | Result |
| --- | --- |
| Baseline before cleanup | PASS: 23 tests in four files |
| Final affected and package run | PASS: 720 tests in 42 files; one existing opt-in browser test skipped |
| Full package Vitest suite | PASS: all 260 tests, included in the final run |
| Shared-helper companion suite | PASS twice: 546 tests in nine files in each run |
| Real native output | PASS twice: two tests per run with the current-checkout image |
| Sign-in and application approval contracts | PASS twice: 45 tests per run |
| Isolated NATS route preparation | PASS: all 19 tests |
| Full typecheck | PASS: all workspaces, package and dev-stack code |
| Final server typecheck | PASS after the last option constants were named |
| Event catalogue | PASS: 175 event types agree |
| Changed application/library ESLint | PASS: zero warnings |
| Changed-function size and parameter checks | PASS; the unchanged older OAuth function is listed below |
| Knip | PASS; two existing configuration hints |
| Whole-stream-read check | PASS: 305 known reads and five rebuild reads; no new read |
| Markdown, changelog, public privacy and secret checks | PASS |

Infrastructure files remain outside the repository ESLint scope. Their changed
functions were checked for size and complexity, and their consumers ran through
the Node and Vitest contracts. The unchanged `oauthSelectionFixture` still has six
parameters and 92 counted lines. Its parsed source matches the base exactly.
Splitting it with its callers remains for follow-up; no size limit was changed.

The final combined run took 2,273.52 seconds. Companion runs took 949.34 and
994.71 seconds. The native runs took 17.47 and 16.57 seconds. The two final Node
contract runs took 39.08 and 41.10 seconds. These are measurements on this host.
All tests, lint, typecheck and builds ran under `nice -n 10`.

## Earlier checks and their causes

The first baseline attempt lacked the gateway tool link. It was stopped, the link
was added, and the baseline passed without a code change.

An overlapping affected run had 466 passes, one routine activation failure during
setup and one existing skip. The overlapping Node contracts had 480 passes and
eight NATS preparation process-deadline failures. The routine case passed alone;
all 19 NATS route cases passed alone. The final full affected run then passed.
No test, access deadline or retry limit changed.

Native output initially timed out even when run alone. Saved container logs showed
that the old shared test image lacked the event package's `memory-text` export,
which the current computer source imports. A separate image was built from this
checkout using the existing build instructions. Both native tests then passed in
two complete runs. `COMPUTER_TEST_IMAGE=ocn-upload-computer:style-1189-s7` selected
that image for the final checks; the shared image tag stayed unchanged.

An intermediate typecheck caught a named event constant whose principal kind had
widened to a string. Keeping its existing literal type fixed the error. Full and
final server typechecks passed afterwards. No assertion was weakened.

[CI](https://github.com/elewa-git/opencrane-new/actions/runs/46216926301),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46216923589)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46216925602)
passed for the source commit. Both approval artifacts and both image artifacts
were present and unexpired before the claim. The final receipt-only commit is
pushed without waiting for its new CI run.

## Code cleanup and work log

- Installed this worktree's dependencies and linked the pinned tools.
- Read the card and checked the date window and open pull requests. A second
  comparison against 11 other open pull requests found no overlapping changed files.
- Reused the shared saved-call type and connection event id function. Split approval
  setup into HTTP, tool-policy and raw-request functions; split viewer setup into
  member and computer steps; separated the fake sign-in provider's request handlers.
- Replaced inline builders and callbacks with named steps, expanded short branches
  and clarified why-comments. Existing tests pinned behaviour before restructuring.
- Passed the gates, obtained exact-source image approvals, ran fresh CORE, copied
  the evidence and released slot 1. No independent review was run by this builder.

The diff has 764 added plus deleted mechanical helper lines across 20 files.
The broad infrastructure directory rule counts 262 of those lines as shipped code;
they are all fixture support. No application or library runtime source changed.
No dependency, event, public API, test assertion, timeout or retry changed.
Package responsibilities and processes are unchanged, so the README contracts
remain unchanged.

The [scope list](scope.json) records the date window, skipped files and remaining
repairs. It also lists unchanged functions in partly cleaned files. Files shared
with open pull requests were skipped when the scope was selected.

Private raw files include `startup.log`, `status-after-core.log`, `teardown.log`,
`status-after-down.log`, `changed-and-package-final.log`, `extra-final-first.log`,
`extra-final-second.log`, `contract-final-first.log`, `contract-final-second.log`
and `load-wait.jsonl`. They are not part of this receipt folder.
