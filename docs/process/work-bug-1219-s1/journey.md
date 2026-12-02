# Slide deck commands and failure reasons

Date: 2 December 2026. **Journey on a fresh dev stack: NOT RUN.**
The baseline reproduction is complete. The fixed package is awaiting its image
checks and exact-commit CI approvals before the acceptance journey.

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
Its next tool call was incomplete after 5,942 input bytes. No deck was published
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

NOT RUN. The planned browser checks send the same request twice at 1280 px and
twice at 390 px. Each must open a produced deck in Files, or show a specific,
plain explanation. A user-triggered response length limit must show its reason
and keep that reason after reload.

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
`lint:deps` passed. CI and package approvals are being rerun for the corrected
commit. The failed job log is retained outside Git as `ci-checks-failed.log`.

The next CI run found that the new document tests had not been assigned to the
computer-image job. An ordinary shard had no computer image, so Docker refused
to start the test container. The fixture-group regression test reproduced that
missing assignment. The document tests now run in the existing image job and
are excluded from ordinary shards. The failed job log stays outside Git as
`ci-test-1-failed.log`. The installed-image checks themselves already passed
locally; no product change, timeout increase or test skip was needed.
