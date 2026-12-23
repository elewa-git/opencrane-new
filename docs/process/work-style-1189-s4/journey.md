# Server style check

Journey on a fresh dev stack: PASS

Date: 28 November 2026. Checked product commit:
`17c9f568f82b215e5f4e336411e3fcc7a58b5e8b`.
The final receipt commit adds documents and pictures only. The running product,
CI and image approvals below apply to that product commit.
Host: Node 22.23.3. The stack used the free test model and real local services.

## Fresh installation and cleanup

Another task held slot 1 while the source checks ran. After it released the slot,
the slot stayed free and the one-minute load stayed below 6 for 324 seconds.
The final five-minute window had ten samples, with a maximum load below 3.98.
The live pilot was excluded. Every stack command used `DEV_STACK_ID=1` and `--id 1`.
The existing private sign-in key was supplied by path only.

`infra/dev-stack/up.sh --fresh --id 1` exited 0 and reported 37 passing checkpoints.
Playwright used browser contexts at 1280 px and 390 px. Status exited 0 with
14 running processes and five healthy endpoints.

All 16 slot pictures and 17 service logs were copied before teardown. Eight selected
pictures were also copied into this folder before teardown. No copy failed.
`infra/dev-stack/down.sh --id 1` exited 0. The final status command exited 0 and
reported `free`. The [result counts](result.json) record these checks and the wait.

## What the person did

1. The owner and members signed in through Zitadel in separate browser contexts.
   Wrong-organisation, expired-session and hostile sign-out checks passed.
2. The member sent messages at both widths. Replies streamed and survived reload
   without duplicates. Stop kept the partial reply after reload.
3. The member uploaded a PDF and asked for its project code. Scanning, text
   extraction, the Willow-47 answer, reload and PDF, text and image previews passed.
   Antivirus test files, unsupported types and oversized files were refused.
   The driver used one deliberate upload retry per width and no preview retry.
4. The member opened the computer view. Assistant replies, removal, suspension,
   wake-up and Pod replacement passed. The computer kept its disk. Removal cleared
   the view in 168 ms at 390 px and 182 ms at 1280 px.
5. Another member and the owner could not read private action history. The owner
   could read organisation metadata without private text. Checks for private text
   in process and model logs passed at both widths.
6. The owner saved paying-group and assistant monthly limits at both widths.
   Over-limit calls were refused before money was reserved. The refusal stayed
   visible after reload.
7. Sign-out, the next credential check and reauthentication passed. Identity tokens
   stayed out of the browser replies and process logs. Member and tool catalogue
   tables were rebuilt from saved events after the browser closed.
8. Service status passed, all selected evidence was copied, and slot 1 was released.

The optional long approval journey and a packaged browser installation were NOT RUN.
This slice requires fresh CORE, package tests and image approvals. Paid model calls
were NOT RUN; the journey used the free test model.

## Pictures

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Reply, reload and Stop | [Desktop chat](workspace-1280.png) | [Phone chat](workspace-390.png) |
| File ready | [Desktop file](upload-ready-1280.png) | [Phone file](upload-ready-390.png) |
| PDF answer | [Desktop answer](upload-1280.png) | [Phone answer](upload-390.png) |
| Monthly-limit refusal after reload | [Desktop refusal](budget-refusal-1280.png) | [Phone refusal](budget-refusal-390.png) |

All eight pictures were visually checked for credentials, private paths and email
addresses. They contain generated test data. CORE also rewrote older receipts.
Nineteen tracked originals were restored after private copies were saved; two new
generated files were moved to private storage. Raw logs stay on the box only.

## Source checks

| Check | Result |
| --- | --- |
| Broad affected tests, twice | PASS: 340 checks in 12 files per run; one existing opt-in check skipped per run |
| Final focused tests, twice | PASS: 31 checks in four files per run; no skips |
| Package Vitest checks | PASS: 260 checks in 20 files |
| Full typecheck | PASS: every workspace, package and dev-stack code |
| Changed-file ESLint | PASS: 15 source files, zero warnings |
| Event catalogue | PASS: 175 event types agree |
| Knip | PASS; two existing configuration hints |
| Changelog and Markdown | PASS |
| Receipt checks and offline links | PASS; external links NOT RUN |
| Whole-stream reads | PASS: 305 known reads and five rebuild reads; no new read |
| Lint-debt check | PASS; two parameter-count exceptions removed |
| Public privacy and secret scans | PASS before both product pushes |
| Independent review by this builder | NOT RUN |

The broad runs checked `14ef68e366c7d99190e75ebfc21fb55fac57e324`, before the last
naming changes. The final focused runs cover those changes. Final typecheck and
ESLint, full CI and both image approvals check the final product source. Package
files did not change between the two commits.
The existing `APPROVAL_BROWSER` opt-in case was NOT RUN in the local broad runs.
Separate local web tests and build were NOT RUN because no web source changed.
The fresh launcher built and served the website for CORE.

No test source changed. Existing tests cover the behaviour being rearranged.
Early draft checks failed because a gateway program link was missing and a draft
schema import was unavailable. The link was added and verified. The import now
uses the validator from the existing public event schema. A later lint check found
an 81-line catalogue watcher. Its existing cancellation check now lives in its
existing row validator. No timeout, assertion or size limit was raised.
All final gates passed. No independent review was run by this builder.

[Full CI](https://github.com/elewa-git/opencrane-new/actions/runs/46183902810),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46183898967)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46183901636)
passed for the product commit. Both approval artifacts and both image artifacts
were present and unexpired before the claim.

## Code cleanup and remaining work

The diff has 817 added plus deleted shipped-code lines across 15 source files.
It expands compact access checks and replies, names constructed inputs, and
separates private approval retry checks, key failure replies and initial-input
formatting into small functions. It shares the existing digest validator and the
two participation-reader identity checks. It reuses the catalogue row validator
for the existing cancellation check. The replaced inline builders and two
parameter-count exceptions are removed. No dependency, event or public API name changes.

The [scope list](scope.json) records 42 window files skipped for open-PR overlap,
99 other window files for the follow-up style check, and the partly cleaned files.
The existing credential and participation calling contracts keep their recorded
parameter-count exceptions. Package responsibilities and processes are unchanged;
README files shared with open pull requests are deferred with those files.

Private raw files include `startup.log`, `status-after-core.log`, `teardown.log`,
`status-after-down.log`, `load-wait.jsonl`, `slot-wait.jsonl`, `baseline-tests.log`,
`focused-tests-1.log`, `focused-final-1.log`, `focused-final-2.log`,
`finish-focused-1.log`, `finish-focused-2.log`, `package-vitest.log` and
`typecheck-final.log`. Raw service logs and extra generated receipts also stay private.
