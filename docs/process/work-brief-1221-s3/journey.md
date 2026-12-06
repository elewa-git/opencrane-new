# Personal Memory with shell and files

Journey on a fresh dev stack: PASS

6 December 2026 (UTC). The one fresh slot-1 package used
`4155c2325c15e09995e6f8b29a95a49715afcdd6`.
Its [application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47590506107)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47590508661)
passed for that exact commit. Both sets of artifacts were present and unexpired.
The branch includes `origin/main` at `daf22dbce`; no further rebase was needed.
Later changes supply a missing shared-assistant test record and this receipt.
Runtime code and image pins are unchanged from the tested package.

The member accepted the invitation, completed welcome and approved Aster. They saved
one preference: “My preferred label for project note files is Juniper-742.” Each
chat prompt asked for the saved label and approved assistant name without supplying
either. Both requests kept the default Memory-on mode.

## Browser results

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Complete welcome and keep the approved Aster persona | PASS | PASS |
| Read the saved preference in personal Memory | PASS after the read-only continuation below | PASS after that continuation |
| Use the saved fact and introduce the assistant as Aster | PASS | PASS |
| Run Python to write and read the note and calculate 17 times 23 | PASS: 391 | PASS: 391 |
| Show the successful command in Activity | PASS | PASS |
| Publish the note through the ordinary scanned-file path | PASS | PASS |
| Keep the reply, Aster, saved label and result after reload | PASS | PASS |
| Download the saved file after reload and read its label and 391 | PASS | PASS |

Both completed replies, both command results and both files were saved. The event
summary contains two prepared Memory records, two Memory loads and two fact
references. It contains two restricted starts, two completed replies, two successful
commands, two uploaded files and two completed turns. There are no unavailable-output
records. The relevant grants name only the member and their own assistant: one grant
for each to the Memory tool, and one for each to the member's personal read scope.

Screenshots: [approved persona](persona-approved-1280.png),
[welcome at 1280 px](welcome-complete-1280.png),
[welcome at 390 px](welcome-complete-390.png),
[Memory at 1280 px](memory-saved-1280.png),
[Memory at 390 px](memory-saved-390.png),
[reply at 1280 px](reply-1280.png), [reply at 390 px](reply-390.png),
[Activity at 1280 px](activity-1280.png), [Activity at 390 px](activity-390.png),
[reload at 1280 px](reloaded-1280.png) and [reload at 390 px](reloaded-390.png).
The [small result file](result.json) records counts and verdicts.

## Collector continuations on the same installation

1. The fact form confirmed Saved. The immediate scopes read then returned HTTP 503,
   and the collector waited for a Remember button on the unavailable screen.
   [That first read was FAIL](collector-memory-read-390.png). A later read-only
   continuation found the existing fact at both widths. It did not save another fact
   or send a model request before continuing. The collector had assumed that Saved
   also meant the Memory read table was ready.
2. The first personal turn completed successfully at 1280 px. The collector then
   looked for an Activity tab named exactly “Activity”. Its accessible name includes
   the activity count. The completed command also uses “Ran a command” and “Completed”.
   The corrected collector reopened that existing chat, finished its Activity,
   reload and download checks, then sent only the remaining 390 px request.

These continuations created no second installation and repeated no model request.
Exactly two chat messages were sent, one for each width. Both used default Memory.

## Installation, spending and cleanup

Only slot 1 was claimed. The pilot in slot 2 and its forwarder were untouched.
Before claiming, slot 1 was free, no other test package was present, DiskPressure
was false and the one-minute load had stayed below six for over ten minutes.
There was 92 GB of free space.

The packaged workflow used `claim.sh --id 1`, `run.sh package-prepare --id 1`, private
preparation with one values-file argument, and `run.sh package-up --id 1 --values`.
It created a new namespace and new volumes. Bootstrap, ownership checks, the initial
backup and warm-up passed. `run.sh package-check --id 1` passed too. The generic
`status.sh --id 1` lists Compose listeners; those were stopped. Package readiness
came from the Kubernetes installer and package check.

Installation used the documented `accepted-dev-box-366` host exception for this
box's swap and crash-report settings. No host setting changed. The fleet marker
was unset only for private provider preparation, installation, forwarding and the
browser commands against the real-provider package. Stand-ins supplied the source
and image tests. The real model supplied the fact use, persona and shell/file work.

This installation recorded **7 euro cents**, with **0 cents reserved**: 1 cent for
provider setup and 6 cents for the two personal turns. Earlier installations recorded
7 cents, so these recorded attempts total 14 cents.

Startup logs and 25 sanitised service logs were captured before teardown. Raw
records remain outside the repository, including `package-up.log`, `browser.log`,
`continuation.log`, `finish.log`, `ci-test1.log` and the image build and licence logs.
Both `package-down --id 1` and `down.sh --id 1` exited zero. The owned forwarder was
stopped, port 25106 was released and slot 1 reported free.

## Changes and checks

- PASS: failing-first commit `256bf0509` reproduced the refused personal reply and
  missing journal text. `c4693cccb` scopes saved reports and journal text through the
  existing session settings. The ordinary file publication checks remain in place.
- PASS: failing-first commit `c2a1fdbec` reproduced the missing command report through
  the computer runner. `b270503b5` uses the same session settings for command results.
  Shared, team, routine and legacy-private commands remain excluded.
- PASS: 26 report and journal tests twice; 74 computer tests twice; 96 existing
  report, Stop and replay regression tests; 90 package source and licence tests twice.
- PASS: the final image's installed-source, command-report and journal checks.
  All 400 runtime components passed licence review. No dependency changed.
- PASS: full typecheck, final computer and server typechecks, event catalogue,
  whole-stream read check, dependency checks, knip, changed-file ESLint, README,
  Markdown and changelog checks. Public privacy and secret scans ran before pushes.
- The first image approvals refused a stale computer source record. The computer was
  rebuilt and checked, and its pins were updated before the fresh installation.
- The initial source CI found a shared bridge fixture without an assistant creation
  record. `7b7cc8fc2` supplies that shared-assistant record. All nine existing tests
  passed twice, with every assertion unchanged. The
  [PR checks](https://github.com/elewa-git/opencrane-new/pull/1266/checks)
  hold the final CI result.
- FAIL: an extra native tool-reload probe on the earlier rebuilt image and the old
  checked image had the same two failures. Old tool names remained in instructions,
  and a later proxy-control request was refused. Its follow-on check was NOT RUN.
  That separate probe was NOT RUN on the final image. Its assertions were unchanged.

All local tests, lint, typechecks and builds ran under `nice -n 10`. The saved-report
sequence, ids and private-exit shape checks remain covered. Shared, group and routine
Memory report refusals keep their existing behaviour. Native Memory MCP enablement
and wider gateway qualification remain outside this change. The PR remains a draft.
