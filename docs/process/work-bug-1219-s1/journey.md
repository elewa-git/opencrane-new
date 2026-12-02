# Slide deck commands and failure reasons

Date: 2 December 2026. **Journey on a fresh dev stack: PASS.**
The fixed package produced four valid decks through the browser. The response
length explanation also passed at both widths, including after reload.

## Baseline reproduction

Used a fresh slot-1 package from `9de885b0ba56a5f046366b84a9f4a5e7c8f6f9cf`.
Application approval: [46803848889](https://github.com/elewa-git/opencrane-new/actions/runs/46803848889).
Scanner approval: [46827391963](https://github.com/elewa-git/opencrane-new/actions/runs/46827391963).
Both had unexpired artifacts. Slot 1 was free and load stayed below 6 for five
minutes before claiming it. The live pilot in slot 2 was excluded and left alone.
The claimed slot used a new namespace and fresh data.

The real provider was used within the 2,000/20,000-cent daily/monthly allowance.
The fleet marker was unset only for the real-provider secret preparation and
package installation commands. Installation used the documented
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` exception.

A new member accepted an invitation, completed the survey, approved the name Aster
and completed welcome onboarding. The browser then sent exactly
`make a short slide deck introducing yourself` in fresh sessions.

The first turn reproduced command exits 127, 0 and 1. Computer records showed:

- `python` was not found.
- System `python3` could not find `pptx` or Pillow.
- System `python3 -m pip` could not find pip.
- The reviewed libraries were installed under `/opt/python/bin`. The launcher
  omitted that directory from `PATH`, and login shells reset `PATH` again.

Four requests recovered and made a deck. The fifth, at 390 px, reproduced
**Reply did not complete · partial reply kept** and **Run interrupted**.
Codex recorded: `Incomplete response returned, reason: max_output_tokens`.
Its next tool call was incomplete after 5,942 characters, or 5,952 UTF-8 bytes. No deck was published
for that turn. Failed shell commands had not ended the turn: the next model
response reached OpenCrane's 2,000-token limit while writing a command.
The runner discarded the native error and reported `model_error`.

A local stand-in then reproduced the exact error with the pinned Codex 0.159.2.
Its `turn/completed` notification had status `failed`, that error message and
`codexErrorInfo: other`. It made no paid model call.

Baseline images: [desktop failure](baseline-failure-1280.png) and
[mobile failure](baseline-failure-390.png). These show the same saved failure.
The [small result file](baseline-results.json) records the five paid attempts.
Total charged: **38 euro cents**, including onboarding. **14 cents remained
reserved before teardown.** Release of that hold was not observed.

The first sign-in attempt overlapped the installer's server restart and stopped
before any prompt. The first file check waited on an Angular host element that
had no visible box; the Files dialog had opened. The later script waited on its
visible controls and downloaded the deck. A repeated welcome check also stopped
before sending a prompt because it read the page before loading finished.
These browser-script checks were corrected without changing the product.

Saved startup, package service and computer logs before teardown. Raw Codex
records, model inputs, downloads and large captures stay outside Git under these
file names: `package-up.log`, `computer-*-codex.jsonl`, `*-service.log`,
`slide-result.json`, `failed-turn-feed.json` and `spending-final.json`.
Package removal and `down.sh --id 1` completed; slot 1 reported `free`.

## Fixed-package acceptance journey

Tested product commit: `b0d800b3480542fe4c76a71fefdd9b07cb71d88e`.
[CI](https://github.com/elewa-git/opencrane-new/actions/runs/46851129315),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46851117383)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46851124496)
were green for that exact commit before preparation. Both approval runs still had
unexpired artifacts. The later receipt commit does not change the tested product.

Slot 1 was free, with no package namespace. Load remained below 6 for over five
minutes before claiming it. The first claim attempt had returned the generic
directory refusal without claiming a slot. Port and directory checks passed;
claiming after the completed wait succeeded. The pilot in slot 2 was left alone.
Package preparation created a new installation with fresh data. The real-provider
commands used the same documented fleet-marker and dev-host exceptions as the
baseline. Installation and `package-check` passed before the browser started.
The ordinary `status.sh` lists Compose processes as stopped for this Kubernetes
package; its exit was 1. The package check, not that Compose list, checked the install.

Browser steps:

1. Sign in as the slot owner and configure the real provider. Invite a new member.
2. As that member, accept the invitation, complete the survey and approve Aster.
3. Complete welcome onboarding. Open a new conversation for each request below.
4. Send exactly `make a short slide deck introducing yourself` twice at each width.
5. Open each deck from Files, download it and check its ZIP integrity and slide XML.
   All four files contain four slides introducing Aster. All eight commands completed.
6. At each width, request 1,500 numbered introduction sentences directly in chat.
   Expand Reply failed, read the response length explanation, reload and read it again.
   The saved feed and computer logs name `model_output_limit` in both cases.

| Request | Width | Result | Evidence |
| --- | --- | --- | --- |
| Deck 1 | 1280 px | PASS: 4 slides, 33,433 bytes | [Files](round-1-1280-preview-0.png) |
| Deck 1 | 390 px | PASS: 4 slides, 33,686 bytes | [Files](round-1-390-preview-0.png) |
| Deck 2 | 1280 px | PASS: 4 slides, 33,843 bytes | [Files](round-2-1280-preview-0.png) |
| Deck 2 | 390 px | PASS: 4 slides, 34,016 bytes | [Files](round-2-390-preview-0.png) |
| Response limit | 1280 px | PASS: reason retained after reload | [Failure](round-limit-1280-failure-reloaded.png) |
| Response limit | 390 px | PASS: reason retained after reload | [Failure](round-limit-390-failure-reloaded.png) |

PowerPoint files open in the Files dialog with its existing message to download
the original file. Rendered PowerPoint slides were not shown or claimed.
The limit explanation reads: “The model reached its response length limit before
it could finish. Ask for a smaller reply.” Unknown provider errors still use the
existing generic failure; private provider text is never shown.

An earlier acceptance attempt failed before running any command. Codex recorded
a gateway 503, `upstream call timeout`. The gateway recorded that its access-and-budget
check lost the client after 2,035 ms. Host load had risen above 13. No model call
was charged. Saved [that failed attempt](earlier-gateway-failure-1280.png) and its
logs separately, waited for the host to settle, then sent the four deck requests
in new conversations. The earlier failure is not counted as a passing request.
No product timeout or retry behaviour changed.

The desktop limit check passed in the UI and after reload. Its extra saved-event
check initially read only the first 100 rows, before the terminal event. The
receipt script was corrected to read every page. It confirmed the desktop event
without another model call, then ran the phone check. The stopped script result
is retained separately; no failed product condition was changed into a pass.

The [small result file](fixed-results.json) records the six completed checks.
This fresh package recorded **21 euro cents charged**, including onboarding and
5 cents for each deck. **24 cents remained reserved** after the two intentional
response-limit failures. Release of those holds was not observed. Across both
fresh packages, the recorded charge was **59 cents**, with **38 cents still
reserved at their respective teardowns**. These are application budget records;
provider settlement after an incomplete response is outside this change.

Saved startup, service and computer logs, and copied these screenshots before
teardown. Raw files stay outside Git: `package-up.log`, `*-package.log`,
`computer-*-codex.jsonl`, `slide-result.json`, `continue-limits.log` and the downloaded
decks. Package removal and `down.sh --id 1` completed. Slot 1 reported `free`,
and the temporary slot-1 forwarder was stopped.

## Own checks

PASS: 69 targeted tests cover native terminal causes, Stop ordering, saved
reports, replay and artifact completion. The changed runner and server tests
passed twice. The chat-state tests passed alone (33 tests) and again in the full
web suite (1,719 tests). The web production build passed with existing Mermaid,
CSS size and CommonJS warnings.

PASS: all workspace type checks, package and dev-stack type checks, event
catalogue (179 types), Knip (two existing configuration hints), changed-file
ESLint, Markdown lint, README checks and changelog lint. Checks used `nice -n 10`.
The combined typecheck process ended with signal 143 during the package project;
all workspace projects had completed. The package and dev-stack projects then
completed separately, and the computer project was checked again after tidying
the native test helper.

PASS: production computer source and runtime-file checks; both installed Python
names create and reopen a deck through native commands. Those two tests passed
twice with no replacement application source mounted. All 104 installed notices
were collected, all 400 scanned components passed review, and
`check:package-licences` passed for all package images. No dependency was added.
The first production build ended with signal 143 during image export; the cached
build then completed. Both logs were retained outside Git.

Made right: shared the bridge failure reasons between journal and server checks,
and moved native outcome checks into a small computer module. This removed the
copied terminal-status check and the copied reason lists. The runner's existing
file limit was not raised, and its counted length did not grow. The native test
uses the existing container helper and a separate probe in the test folder.
No independent review was run or claimed.

CI on the first pushed commit found that the dependency checker’s separate list
of public event entry points did not include the newly exported failure reasons.
A regression test failed for that omission. The checker now allows that declared
entry and still refuses private event modules. The new test passed twice, and
`lint:deps` passed. The final CI and both approvals passed for the corrected
commit listed above. The failed job log is retained outside Git as `ci-checks-failed.log`.

The next CI run found that the new document tests had not been assigned to the
computer-image job. An ordinary shard had no computer image, so Docker refused
to start the test container. The fixture-group regression test reproduced that
missing assignment. The document tests now run in the existing image job and
are excluded from ordinary shards. The failed job log stays outside Git as
`ci-test-1-failed.log`. The installed-image checks themselves already passed
locally; no product change, timeout increase or test skip was needed.

The final CI run passed every job, including both installed document tests in the
computer-image job. The local dependency-entry test and the 11 CI-selection tests
passed twice. The change contains 89 added plus deleted lines of shipped code.
