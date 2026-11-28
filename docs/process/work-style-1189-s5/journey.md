# Website style check

Journey on a fresh dev stack: PASS

The checked product commit is `98f15296cbc187e0f3450e6fecf5525cc8a7482f`.
The final receipt commit adds documents and pictures only. Image approvals and
the running product checks apply to that product commit.
Date: 28 November 2026. Node 22.23.3.

## Fresh installation

Slot 1 stayed free, no competing package stack was running, and the one-minute
load stayed below 6 for 324 seconds before the claim. Eleven samples had a maximum
load of 5.35. The live pilot was excluded. Every stack command used `DEV_STACK_ID=1`
and `--id 1`. The existing private sign-in key was supplied by path only.

`infra/dev-stack/up.sh --fresh --id 1` exited 0. Startup, CORE and the loopback
listener check produced 37 passing checkpoints. Playwright used real browser
contexts at 1280 and 390 px. Status exited 0 and showed 14 running processes,
seven Compose containers and five healthy endpoints.

All eight selected pictures and 16 service logs were copied before teardown.
`infra/dev-stack/down.sh --id 1` exited 0. A status command started during teardown
ended with signal 143; that command result is PARTIAL. The separate status check
made after teardown exited 0 and reported `free`. No slot-1 Compose container
remained. Cleanup is complete. The [result counts](result.json) record the checks.

## What the person did

1. The owner and member signed in through Zitadel in separate browser contexts.
   Wrong-organisation, expired-session and hostile sign-out checks passed.
2. The member sent messages at both widths. Replies streamed, survived reload
   and appeared once. Stop kept the partial reply after reload.
3. The member uploaded a PDF and asked for its project code. Scanning, text
   extraction, the Willow-47 answer, reload and PDF, text and image previews passed.
   EICAR files, unsupported types and oversized files were refused.
   The existing driver used one upload retry per width and no preview retry.
4. The person opened the computer view. Assistant replies, removal, suspension,
   wake-up and Pod replacement passed. The computer kept its disk.
5. Another member and the owner could not read private action history. The owner
   could read organisation changes without private chat text. Checks for private
   text in process and model logs passed at both widths.
6. The owner saved paying-group and assistant monthly limits at both widths.
   Over-limit calls were refused without a reservation and stayed refused after reload.
7. Sign-out, the next credential check, token privacy, member replay and catalogue
   replay passed. The browser closed before the read tables were rebuilt.

The optional long-chat approval journey and the separate group and ownership
journeys were NOT RUN. Default CORE skips them. A packaged browser installation
was NOT RUN; this slice requires fresh CORE.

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
generated files were moved to private storage. Raw logs stay on the box only.

## Source checks

| Check | Result |
| --- | --- |
| First selected baseline | PASS: 46 tests in six files |
| Integration-detail baseline | PASS: 26 tests |
| Related review, keyboard and workspace baseline | PASS: 144 tests in three files |
| Full web package suite after cleanup | PASS: 1,696 tests in 93 files |
| Second focused web run | PASS: 216 tests in ten files |
| Package Vitest suite | PASS: 260 tests in 20 files |
| Package website and image approval Node contracts | PASS: 36 tests in four files |
| Production web build | PASS; existing Mermaid, CSS-size and noVNC warnings remain |
| Full typecheck | PASS: all workspaces, package and dev-stack code |
| Event catalogue | PASS: 175 event types agree |
| Changed-file ESLint | PASS: 11 source files, zero warnings |
| Knip | PASS; two existing configuration hints |
| Whole-stream-read check | PASS: 305 known reads and five rebuild reads; no new read |
| Markdown, changelog, public privacy and secret checks | PASS |

The first broad package attempt omitted the required disposable database setting.
Its database cases failed during setup and the run was stopped. All 260 tests then
passed with the required shared disposable database. No code, assertion or timeout
changed for that run.

One intermediate build failed because a named callback did not retain the
TypeScript check that a file id exists. Capturing the checked id before defining
the callback fixed it. The next build passed. The first uncapped full web attempt
was stopped to reduce host load; it is PARTIAL. The completed full suite and focused
run used two workers. All tests, lint, typecheck and builds ran under `nice -n 10`.

No test source changed. Existing tests pin the behaviour before this mechanical
cleanup; there is no new behaviour or product bug fix requiring a failing
regression test. No independent review was run by this builder.

[CI](https://github.com/elewa-git/opencrane-new/actions/runs/46196905423)
was PARTIAL when this receipt was written: the full checks job, image and browser
fixtures, and three of four test shards passed. One shard was still running.
CI must finish before merge.
[Application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46196923026)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46196925150)
passed for the product commit. Both approval artifacts and both image artifacts
were present and unexpired before the claim.

## Code cleanup and work log

- Installed this worktree's dependencies and linked the pinned tools.
- Checked the date window and open pull requests, then selected unshared files.
- Reused protocol schemas and upload state. Named request inputs and upload
  callbacks, separated parser steps, and expanded one-line branches. Removed the
  inline builders and callbacks they replace. No function needed a new size limit.
- Passed the source gates, obtained image approvals, ran fresh CORE, copied the
  evidence and released slot 1. The worktree remains available for review.

The diff has 578 added plus deleted shipped-code lines across 11 source files.
No dependency, event, public API, validation rule, timeout or retry changes.
Package responsibilities and processes are unchanged. The README files are also
shared with open pull requests and remain unchanged.

The [scope list](scope.json) records the date window, skipped files and remaining
functions. Shared files wait for their open pull requests to merge. The workspace
needs a larger split that reduces its existing file-size exception. Earlier
functions outside the date window remain for later cleanup.

Private raw files include `startup.log`, `status-after-core.log`, `teardown.log`,
`status-after-down-final.log`, `load-wait.log`, `package-vitest-pg.log`,
`package-web-node.log`, `web-tests-capped.log` and `web-focused-final.log`.
