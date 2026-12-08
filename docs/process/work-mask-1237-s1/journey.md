# Terminal output masking

Journey on a fresh dev stack: PASS on 8 December 2026. The assistant printed
dummy API key, bearer token and session values. The computer view and saved
screenshots hide them and show the plain safety note. Ordinary output stays
readable. Welcome finished through `completePersonalWelcome()`, which calls
`approvePersona()`.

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
- PASS: [ci-ok on source `c981835f3`](https://github.com/elewa-git/opencrane-new/actions/runs/48015650755),
  including full checks, both fixture jobs and all four test shards.
- NOT RUN locally: full root test suite, real-provider calls and a new application image.

The [native desktop picture](native-fixture.png) was visually inspected. Recognised
samples are hidden, ordinary output stays readable and the final line appears.
The fresh browser views and saved screenshot checks passed. See the receipt
table below for both widths and reopened screenshots.

## CI test assignment

An ordinary shard in the first CI run failed before the environment assertion:
the new real-process test needs the computer image, which that job does not build. The test
now belongs to the existing image fixture job. The routing test first failed
because that assignment was missing, then passed twice after the list was fixed.
No product change, retry or timeout increase was used.

The completion test also checks the completed display before delayed executor
output is delivered. Restoring the old mirror made all three completion tests
fail. Restoring the fixed mirror made them pass twice. All product source hashes
were checked again after restoration and match the pinned image.

## Fresh installation

The 1-minute load stayed below eight across six checks over three minutes.
Slot 1 was free before the claim and was the only slot used. Slot 2, the live
pilot, was not used. The fresh stack reported all services healthy before the
browser run. Teardown returned slot 1 to free.

The journey signed in, approved the persona, finished welcome, and sent the
masking request. It watched the computer at 1280 px and 390 px, saved a
screenshot at each size, reloaded the page and reopened each saved screenshot.
It also confirmed that a signed-out viewer receives HTTP 403. The free stand-in
was used and spending was 0 cents. The [small result record](results.json)
contains the safe results.

| Width | Fresh computer view | Saved screenshot after reload |
| --- | --- | --- |
| 1280 px | [PASS](completed-view-1280.png) | [PASS](saved-screenshot-1280.png) |
| 390 px | [PASS](completed-view-390.png) | [PASS](saved-screenshot-390.png) |

The pictures show the hidden values, the plain safety note and readable normal
output. They were saved in this receipt folder before teardown.

The cosmetic extra hidden notice for a trailing newline in an unclosed private-key
block is unchanged. The requested control-marker and PGP fixes are covered above.

Raw logs stay outside the repository. Current file names include `red.log`,
`environment-red-protected.log`, `final-tests-1.log`, `final-tests-2.log`,
`image-build-clean.log`, `final-contents.log`, `final-image-licences.log`,
`final-notices.log`, `typecheck.log`, `eslint-branch.log`, `availability.log`,
`fixture-routing-red.log`, `fixture-routing-green-1.log`,
`fixture-routing-green-2.log`, `completion-mutation-red.log`,
`completion-strengthened-1.log` and `completion-strengthened-2.log`.
Only this summary, small results and PNG screenshots belong in the receipt folder.

The [previous journey record](https://github.com/elewa-git/opencrane-new/blob/da8c67b3f3b76882c60f17afea73d4c40c3b63c9/docs/process/work-mask-1237-s1/journey.md)
records the earlier passing focused checks, the ordinary HTTP chat failure and the
passing PDF-only check on that installation. Those results do not qualify the new
computer image. The earlier chat failure's cause remains unproved.
