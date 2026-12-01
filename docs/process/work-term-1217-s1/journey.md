# Read-only terminal journey

Journey on a fresh dev stack: PARTIAL

The rework has passed its source and installed-image checks. Its fresh packaged
journey is NOT RUN while image approvals and a safe spare-slot load window are
pending. Earlier visual evidence below passed, but its admitted-member refusal
was NOT RUN. Those earlier runs do not complete the access journey.

The earlier fresh packaged install used approved product commit
`841d98ae12b3f062e89e51f46798348fae5586a2` in slot 1. Installation and package health
checks passed. The selected screenshots were inspected before assigning PASS.
The computer image digest is
`sha256:6f068ca9366e56553850ed6c94570dbb9e227839d4d0efc54b68fdb5c24e5214`.

## Final fresh journey

1. Claim slot 1 after the host and ownership guards pass. Prepare the exact-commit
   approved artifacts and install a new package namespace and storage.
2. Sign in through SSO. Save the survey, approve the persona and answer the welcome
   question. Read completion before entering chat; the answer is not sent again.
3. Open a new chat, send Hello and watch the computer. See the read-only label,
   output note and Waiting for your next request.
4. Ask the assistant to run the command proof. A real unbuffered Python command
   prints its first line, waits five seconds and prints its final line.
5. At 1280 px and 390 px, see the masked command label, first line and Running
   together. Then see both lines, exit code 0, duration and the idle message.
6. Check that the viewer has no command input. A signed-out view request returns
   403; the sign-in page has no computer display.
7. Sign in with the second SSO account. Its identity is checked, but it is not
   admitted to this silo. Its chat-list and owner-chat viewer requests both return
   403. An admitted nonparticipant was not checked live.
8. Copy all screenshots and startup and service logs outside the slot. Stop the
   browser connection, run package teardown and run slot teardown. Both passed.

| Width | Idle | First output while Running | Both lines, result and duration |
| --- | --- | --- | --- |
| 1280 px | [PASS](idle-1280.png) | [PASS](live-1280.png) | [PASS: 5152 ms](result-1280.png) |
| 390 px | [PASS](idle-390.png) | [PASS](live-390.png) | [PASS: 5302 ms](result-390.png) |

The [sign-in screen](sign-in-required-1280.png),
[capture results](results.json), [signed-in refusal](signed-in-refusal.json) and
[visual check record](qualification.json) complete the evidence.
CAPTURED means images were saved; it is not an automatic visual PASS.

The short desktop recording sampled idle while its command was still queued.
One further desktop command was watched with the viewer kept open through
completion. Its first line and Running appear together in the linked frame.
No product timeout or five-second command duration was changed. The phone's
original live frame contains the first output line while Running.

The documented local exception
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` was used because this box has
swap. Only slot 1 was used. Raw logs and surplus frames remain outside the
repository. The seven final screenshots were copied before teardown.

[CI](https://github.com/elewa-git/opencrane-new/actions/runs/46297765684),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46297771020)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46297773838)
passed for that exact product commit. Every CI job passed on its first attempt.
The approval artifacts were present and unexpired before preparation.
The final receipt commit changes no product code; its CI is not awaited.

The extra signed-in browser check recorded both 403 assertions and printed PASS,
then exited with code 143. A signal trace completed with code 0 and the same
assertions. The original exit remains unexplained; no source or timeout change is
claimed to have fixed it. The required browser journey and the longer desktop
observation both completed with code 0.

## Second fresh install

PASS for the runtime at approved commit `3972461fa5a58292d1d247928208d126485a580e`.
It used a new slot-1 package namespace and storage, the free stand-in model and
real Codex commands. Installation and package health checks passed.

1. Sign in through SSO. Save the welcome survey, approve the persona and answer
   the final welcome question. Use Check completion to read the saved result.
2. Open a new chat and send Hello. Open the read-only computer view.
3. At 1280 px and 390 px, see Waiting for your next request and the output note.
4. Ask for the command proof. A real unbuffered Python command prints its first
   line, waits five seconds and prints its final line.
5. See Activity's masked command label, the first line and Running together.
   Then see both output lines, exit code 0 and duration. The idle message returns.
6. Check that the viewer has no command input. A signed-out viewer request
   returns 403; the sign-in page has no computer display.
7. Sign in with the second SSO account. It is not admitted to the silo: both its
   chat-list request and its request to watch the owner's chat return 403.
8. Save screenshots and service logs before package and slot teardown.

The [desktop live frame](attempt-2/live-1280.png) and
[phone live frame](attempt-2/live-390.png) show output before exit.
The [capture results](attempt-2/captures.json) say CAPTURED for each width;
visual inspection confirmed the checks above.
The [signed-in refusal](attempt-2/signed-in-refusal.json) records the second
account's actual status. An admitted nonparticipant was not checked live.

The browser check completed twice after correction, at both widths. Its earlier
version mistook a changed picture for evidence of live output and looked for the
sign-in button on the protected workspace page. The corrected version records
several updates during one command, leaves their visual verdict to a person and
checks the actual sign-in page. It changes no product timeout or command duration.

The setup script also stopped once before opening the browser because it reused
a variable name. That name was fixed. A saved welcome answer needed the visible
Check completion control before entering chat. Neither case changed product code.

The documented local exception
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` was used because this box has
swap. Only slot 1 was used. Screenshots and startup and service logs were copied
outside the slot before teardown. Both package and slot teardown passed.

The successful CI and approvals for that runtime are
[CI](https://github.com/elewa-git/opencrane-new/actions/runs/46291785331),
[application](https://github.com/elewa-git/opencrane-new/actions/runs/46291850825) and
[scanner](https://github.com/elewa-git/opencrane-new/actions/runs/46291854478).
Every CI job passed on its first attempt. Both approval artifact sets were present
and unexpired before preparation.

## First fresh install and the idle fix

FAIL on the earlier approved commit `f09529c9b`. The command, live output and exit
result appeared at desktop width, but the output widget pushed the idle label off
screen. The [idle picture](attempt-1/idle-1280.png),
[live output](attempt-1/live-1280.png) and
[finished command](attempt-1/result-1280.png) record that attempt.

Test commit `bde0dc2e9` fails against that image with
Keep the idle message on screen. The fix gives the output widget a small initial
height, leaving room for its status label. The corrected installed image passes
the visibility test twice at both widths. Both teardown commands completed after
the first attempt's screenshots and logs were copied.

## Source checks

- PASS: 156 focused tests twice before the layout correction. They cover command
  masking, output, results, idle state, limits, Unicode and two concurrent chats.
- PASS: two native tests twice against the corrected installed image. They read
  the real window's first output line before exit, then both lines, result and
  duration. They check read-only text and the whole idle label at both widths.
- PASS: enabling text editing makes its test fail; restoring the guard passes.
- PASS: 16 Stop and terminal identity tests twice. Removing the trusted-parent
  check fails its test; restoring it passes. No process-inspection rights were added.
- PASS: installed-source checks and all 400 image component licence checks.
  The 516 collected notices and reviewed inventory remain unchanged after the
  layout fix. Package licence checks and four checks of saved file hashes pass.
- PASS: 11 CI fixture-selection tests twice.
- PASS: full typecheck, event catalogue (175 types), Knip and changed-file ESLint
  after the browser correction. Markdown and changelog lint pass. Public privacy
  and secret scans run before each push.
- NOT RUN: the Kubernetes-only standalone viewer journey. Its shared desktop start
  command passes in the Docker runtime fixture. Paid-model qualification is outside
  this slice.

## Work and clean-up

Failing tests pinned the active-command path, Unicode trimming, the missed first
output line, standalone desktop launch and overlapping commands before their fixes.
The first test commit is `c7ece10fc`. The first-line regression is `6bf2ae5a8`, the
standalone launch regression is `af0fc3bfd` and the overlapping-chat regression is
`3d6a4741b`.

The implementation shares Activity's command masking and labels, Unicode trimming,
output limits, pipe writing and fixed terminal launch details. The driver type was
moved out of the large turn runner. The terminal uses a private pipe and a small Tk
window. The browser check's weak pixel comparison was deleted. No size limit was
raised. Shipped code: 653 added plus deleted lines, excluding tests, documents and
generated image and licence records.

Raw logs and surplus frames stay outside the repository. Relevant names include
`idle-visible-red.log`, `idle-native-2.log`, `second-package-up.log`,
`second-live-frame-capture.log`, `second-live-frame-check-2.log`,
`second-signed-in-refusal.log`, `second-before-down-services.log`,
`final-package-up.log`, `final-browser-terminal.log`,
`final-desktop-followthrough.log`, `final-refusal-diagnostic.log`,
`final-refusal-signal-trace.log` and `final-before-down-services.log`.

An earlier CI commit had an unexplained timeout in an unchanged Stop test. Both
cases and its full 47-test file passed locally, and the failed job passed on a
diagnostic rerun without source or timeout changes. That did not prove its cause
was fixed. The later CI run linked above passed without a rerun.
