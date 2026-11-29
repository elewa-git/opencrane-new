# Read-only terminal journey

Journey on a fresh dev stack: NOT RUN

The local checks below pass. The required packaged journey will use secondary
slot 1, after CI approves the exact product commit. Slot 2 holds the pilot and is
excluded from this work.

## Required steps

1. Install the approved package in a fresh slot 1.
2. Sign in as a chat member and open the computer view.
3. Check the idle message at 1280 px and 390 px.
4. Ask the assistant to run a command that prints output.
5. See the masked command and output before it finishes, then its exit result and
   duration. Check both widths and save screenshots.
6. Check the existing refusal for someone who cannot read the chat.
7. Copy the screenshots and any failure logs, then remove the claimed stack.

The journey uses the local stand-in model to request a real command from Codex.
It checks command execution and the viewer, without calling a paid model.

## Source checks

- PASS: 156 focused tests, twice, after all changes. These cover command masking,
  live output, results, idle state, limits, whole Unicode characters and commands
  running in two chats. The new test functions and message values have names.
- PASS: the final installed image runs a real Codex command and the Tk widget
  fixture twice. The displayed text contains the first output line while the command
  is still running, then both lines, exit code and duration. The widgets refuse text
  edits at both widths.
- PASS: the read-only check fails when editing is deliberately enabled and passes
  after the guard is restored.
- PASS: full typecheck, then the computer typecheck after the final renderer
  change. Event catalogue (175 types), Knip, changed-file ESLint, changelog lint
  and Markdown lint pass.
  The dev-stack files pass ESLint with their own TypeScript project configuration.
- PASS: the final image contains the current source and passes its installed-file
  checks. Its licence review accepts all 400 components and records 516 notice files.
- PASS: the 11 CI fixture-selection tests, twice.
- PASS: public privacy and secret scans before publishing the computer image.
- NOT RUN: fresh packaged journey. CI and both package approvals must pass for the
  pushed product commit first.

The first test commit is `c7ece10fc`. It failed because active command notifications
were not sent to the desktop. A separate test reproduced a Unicode character being
split by the output limit before that cause was fixed.

The implementation shares Activity's command redactor and labels. The driver type
was moved out of the large turn runner. The terminal uses a private pipe and a Tk
window, without a command input or a new network listener. Shipped code changes:
655 added plus deleted lines, excluding generated image and licence records.

Raw logs and scan captures stay outside the repository. Relevant file names are
`term-1217-native-final.log`, `term-1217-readonly-mutation.log`,
`complete-build.log`, `complete-contents.log`, `complete-licences.log`,
`complete-native-1.log`, `complete-native-2.log`, `clear-native-2.log` and
`clear-focused-final-2.log`.

## Desktop stop checks

The first CI image-fixture run failed because the stop checker did not recognise
the new terminal process. Its process-count checks also expected the empty desktop.
The existing regression test reproduced that failure before the fix.

PASS: all 11 stop tests and five terminal identity tests, twice. The check recognises
only the fixed program, process name and arguments under the trusted desktop parent.
Unexpected desktop work still refuses full quiet proof. Removing the parent check
makes its test fail; restoring it passes. The two existing automation cases also
pass. No process-inspection rights were added.

The final image's installed-source check, real command fixture and 400-component
licence review pass after this correction. CI must approve the corrected pushed
commit before the packaged journey starts.

## First live output line

The native command watcher attached after the process started. It missed the first
output line, although that line appeared in the final command result. The stronger
native test failed against the previous image for that reason. The regression test
commit is `6bf2ae5a8`.

The supervisor now reads the existing executor output stream and keeps a bounded
copy for the bridge. The bridge matches its thread to an active turn that allows
local commands. Early output can arrive before the command-start notification;
the terminal keeps it until that notification arrives. The tests also check that
restricted turns, finished turns and file helpers cannot forward this output, and
that none of it enters the saved journal.

The implementation shares the output limit and Unicode trimming function between
the supervisor and terminal. It reuses the same bounded pipe writer for both
connections. The native test reads the text displayed in the real window and waits
for the turn-completed report directly, rather than assuming that it arrives when
the command finishes. The screenshot fixture supplies an empty terminal pipe and
passes its idle-window check.

## Standalone desktop launchers

A caller check found that the Kubernetes viewer fixture also starts the desktop
without an assistant. Its old start command did not supply the terminal pipe. The
new runtime test reproduced the desktop exiting before the terminal stayed open;
the failing test commit is `af0fc3bfd`.

Both standalone desktop fixtures now share one start command that holds the pipe
open. The Docker runtime check sees the idle window. The Kubernetes-specific
viewer journey was not run. The packaged journey below uses the production
computer entrypoint.

## Commands running in two chats

A late result from an older chat could replace a newer command and show the idle
message while that newer command still ran. The failing test commit is `3d6a4741b`.
The terminal now keeps each command's turn and start time together. A new request
removes finished commands while keeping commands still running in other chats.
A turn ending affects only its own commands. The tests also reuse a command id
across two turns, so ownership cannot depend on that id alone.
