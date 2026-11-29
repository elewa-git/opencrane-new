# Read-only terminal journey

Journey on a fresh dev stack: NOT RUN

The source checks are in progress. The required packaged journey will use secondary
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

- PASS: 144 focused tests, twice. These cover command masking, live output,
  results, idle state, limits and whole Unicode characters.
- PASS: the real Codex command and Tk widget fixture, twice, then once more with
  the final production image. The widgets refuse text edits at both widths.
- PASS: the read-only check fails when editing is deliberately enabled and passes
  after the guard is restored.
- PASS: full typecheck, event catalogue (175 types), Knip, changed-file ESLint,
  changelog lint and Markdown lint. The computer and journey typechecks also pass
  after the final code changes.
- PASS: the final image contains the current source and passes its installed-file
  checks. Its licence review accepts all 400 components and records 516 notice files.
- PASS: public privacy and secret scans before publishing the computer image.
- NOT RUN: fresh packaged journey. CI and both package approvals must pass for the
  pushed product commit first.

The first test commit is `c7ece10fc`. It failed because active command notifications
were not sent to the desktop. A separate test reproduced a Unicode character being
split by the output limit before that cause was fixed.

The implementation shares Activity's command redactor and labels. The driver type
was moved out of the large turn runner. The terminal uses a private pipe and a Tk
window, without a command input or a new network listener. Shipped code changes:
482 added plus deleted lines, excluding generated image and licence records.

Raw logs and scan captures stay outside the repository. Relevant file names are
`term-1217-native-final.log`, `term-1217-readonly-mutation.log`,
`qualified-build.log`, `qualified-contents.log` and `qualified-licences.log`.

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
