# Terminal output masking

Journey on a fresh dev stack: NOT RUN. The completion fixes pass the focused
checks. The new browser journey is waiting for a free secondary slot and the
required five minutes with host load below six.

## Changes checked

The native completion test first exposed a private-key body after the final text
lost its opening marker. The command now keeps its checked stream output and
filter state through completion.

The ordering tests hold back real executor batches until after native output and
command completion. Only the supervisor knows the command's environment values,
so the production bridge now displays only its checked snapshots. Final snapshots
can update a completed command while the turn still permits local tools. Every
recorded display frame must hide the samples. Ordinary final output must still
appear. Both arrival orders pass.

A real-process test first showed supervisor-only variable names in the bridge
process. The bridge now receives only its six allowed environment variables.
Supervisor secrets stay inside the supervisor's filter. The test uses the existing
protected-container fixture so it can inspect the protected process.

New marker tests first failed for terminal title controls (OSC), alternate colour
controls (C1 CSI), backspaces and PGP private-key blocks. These now pass, including
character-by-character output. The existing timer clears its saved handle before
checking backpressure; its delayed-pipe test still passes.

The failing test commits are `bc3801bed` and `930ad5fc0`. The product fix is
`97fd0b08150244e271415970dcaa365c52740e61`; `2b68b2c6e` separates starting a
terminal control sequence from consuming one already in progress. Tests passed
before and after that small cleanup. The rebase onto `e21501622`
completed before these commits. No assertion, deadline, access check or size limit
was weakened. No dependency was added.

## Image and source checks

The rebuilt computer image is
`sha256:e171cec07e1533aa7fc9ea8d88ffd96f9d5c3e5cfa1fa6ff3fbacd61f3cf9def`.
Its installed computer source, shared checks and filesystem match this checkout.
The package pins and recorded source hashes name that image.

- PASS: 86 focused tests twice, in 87.73 and 81.73 seconds. These include every
  existing leak test, the new completion and environment tests, the native desktop
  and the model/display boundary test. Long extracted document text reaches the
  model unchanged while the display hides its sample secret.
- PASS: production computer image build, installed-source and filesystem checks.
- PASS: all 400 reviewed licence components are unchanged and accepted; all 104
  required notices were collected. The package licence check passes too.
- PASS: event catalogue, Knip, changelog and Markdown checks.
- PASS: changed computer functions pass ESLint without warnings.
- PASS: public privacy and secret scans before the source push.
- PASS: full workspace, package and dev-stack typecheck, with computer typecheck
  repeated after the final cleanup; all changed branch code passes ESLint.
- NOT RUN: full root test suite, real-provider calls and a new application image.

The [native desktop picture](native-fixture.png) was visually inspected. Recognised
samples are hidden, ordinary output stays readable and the final line appears.
The fresh browser views and saved screenshot checks remain outstanding.

## CI test assignment

The first CI run failed before the environment assertion: the new real-process
test ran in an ordinary shard, which does not build the computer image. The test
now belongs to the existing image fixture job. The routing test first failed
because that assignment was missing, then passed twice after the list was fixed.
No product change, retry or timeout increase was used.

The completion test also checks the completed display before delayed executor
output is delivered. Restoring the old mirror made all three completion tests
fail. Restoring the fixed mirror made them pass twice. All product source hashes
were checked again after restoration and match the pinned image.

## Fresh installation

The availability wait checks slot 1 and other secondary packages. Slot 2 is the
live pilot and is excluded. It will claim only slot 1, use `up.sh --fresh --id 1`
and always run `down.sh --id 1`. The owner stack and live pilot are untouched.

Raw logs stay outside the repository. Current file names include `red.log`,
`environment-red-protected.log`, `final-tests-1.log`, `final-tests-2.log`,
`image-build-clean.log`, `final-contents.log`, `final-image-licences.log`,
`final-notices.log`, `typecheck.log`, `eslint-branch.log` and `availability.log`.
Only this summary, small results and PNG screenshots belong in the receipt folder.

The [previous journey record](https://github.com/elewa-git/opencrane-new/blob/da8c67b3f3b76882c60f17afea73d4c40c3b63c9/docs/process/work-mask-1237-s1/journey.md)
records the earlier passing focused checks, the ordinary HTTP chat failure and the
passing PDF-only check on that installation. Those results do not qualify the new
computer image. The earlier chat failure's cause remains unproved.
