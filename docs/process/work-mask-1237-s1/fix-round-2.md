# Terminal masking fixes

## Findings and changes

- FIX 1: added plain explanations beside token matching, the private-key closing
  line and sequence-number use. Tests keep whole tokens and closing lines hidden,
  and prove that repeated output or closure frames cannot append twice.
- FIX 2: split locator reads, buffer encoding and Python encoding into named
  steps. Named the notification parameters before sending them. The changes use
  the same fixtures and keep their assertions.
- Runtime reproduction for these two maintenance findings: NOT RUN. Neither
  finding alleged a behavioural defect. Tests pin the behaviour; the source diff
  supplies the missing explanations and separate statements.
- The additional checks found exposed text when a carriage return split a secret,
  when colour codes or a carriage return broke a private-key opening marker, and
  when a new command supplied its secret through the executor environment. Each
  failure was observed and committed as a test before its fix.
- Short values could change the letters in an inserted `[hidden]` marker. A known
  session value containing a provider-key prefix could also leave its suffix
  visible. The filter now finds all matching characters in the original line,
  then hides overlapping matches together. Empty values stay ignored; short
  values still receive exact masking without changing inserted markers.
- The first local attempt to protect inserted markers split text around the
  marker itself. A test caught a literal secret containing that text. A second
  test caught overlap with a provider key. Those attempts were replaced before
  committing product code. The final code shares the same matching pass for all
  secret types. No dependency, access rule, event type or size limit changed.
- A further test found that colour codes split into individual bytes could use up
  the saved marker text. The filter now keeps their state separately. A stateless
  utility call was unsuitable because it treats unfinished colour codes as complete.
- A 64 MiB chunk then exposed excess memory use in the new character loop. Its
  failing test ran out of heap space. The final code keeps ordinary string chunks
  intact and copies ranges around control codes. The test passes with a stricter
  128 MiB heap. The child cannot write a core dump.
- The short-value check also needed to cover the bridge checking a snapshot again.
  Two tests caught the notice changing on that second check, both before and after
  command start. Existing notices are now included in the hidden ranges. This
  keeps repeated checks stable without ignoring short values or breaking a literal
  secret whose own text contains the notice.

- MINOR 3: the existing signed-out refusal is retained. New authenticated guard-sensitive
  cases are NOT RUN, as the review did not require extending this journey. No access
  rule or assertion changed.
- MINOR 4: image evidence separates the earlier fresh masking journey from the
  runtime rebuilt after main advanced. The full publishing script and earlier MCP
  probes remain NOT RUN here.

## Focused checks

All names below refer to tests in the computer package.

| Check | Test name | Result |
| --- | --- | --- |
| Split chunks, colour codes and carriage returns | `hides a chunk-split secret with control text %j and releases the next line`; `keeps a private-key block hidden when control text %j breaks its opening marker` | PASS |
| Late readers, reconnects and saved output | `keeps delayed and reconnected desktop pipe buffers free of raw history`; `filters cached and completed scrollback before trimming away a private-key header` | PASS |
| Filter errors, EOF and oversized lines | `does not publish a raw fallback when the output filter throws`; `checks %s at executor EOF and consumes closure once`; `replaces very long and binary lines while keeping the next ordinary line`; `hides a 64 MiB output chunk within the computer memory limit and releases the next line` | PASS |
| Filtered desktop and screenshots | `hides native secrets in the live desktop, completed desktop, reports and logs` | PASS; fresh browser journey passed at both widths |
| New or rotated values, empty and short values | `masks new and rotated command environment values without a supervisor environment change`; `keeps empty and short values from corrupting hidden markers or hiding every character`; `keeps hidden markers intact through cached and repeated executor checks (early: %s)` | PASS |

Windows line endings stay readable. A carriage return inside a line hides that
line. A filter exception stops publication; there is no raw-output fallback.
The delayed-reader test covers both queued pipe frames and the newest complete
screen. The scrollback test checks filtering before a private-key header is trimmed.
The screenshot route reads the same authenticated desktop pixels as the viewer.

## Source checks

- PASS: 85 focused terminal tests twice against the rebuilt installed image.
  The runs took 42.38 and 37.47 seconds. Both include the real native terminal.
- PASS: workspace, package and dev-stack typecheck; computer typecheck repeated
  after the final private-marker change.
- PASS: event catalogue, Knip, changelog, Markdown and changed-file ESLint.
  The infrastructure harness also passed ESLint with its existing local project
  configuration; the repository's default command ignores infrastructure files.
- PASS: production Dockerfile build, installed source and filesystem checks.
- PASS: all 400 image components passed the licence gate. Their reviewed records
  are unchanged. The package licence gate passed with the new computer pin.
- PASS: rebased onto `d5d407f58` without conflicts; the rebase finished.
- NOT RUN: full root test suite, a saved full application-image check and the full
  publishing script. Earlier MCP probes R2 and R7 failed on both branch and
  unchanged main; they were not repeated. No application image was built here.
- NOT RUN: authenticated refusal cases beyond the existing journey's signed-out
  check. That case proves HTTP 403, not the sensitivity of every access guard.

## CI repair after the changelog gather

The first pushed head passed all four test shards and both fixture jobs. Its
checks job failed because the operator contract test still opened an unreleased
note removed by the main-branch changelog gather. The test file was identical on
this branch and `origin/main`; that note was absent on both.

- PASS: reproduced the missing-file failure with the focused Node test and
  committed its named inputs before the fix.
- PASS: the test now reads the maintained READMEs and ledger. All claim, date,
  source, measurement and refusal assertions remain. The separate screenshot
  checks remain too. Temporary release notes are no longer contract inputs.
- PASS: both operator contract tests twice. The change affects tests and their
  description, so the running fresh stack does not need another installation.

Raw logs: `ci-checks-a15.log`, `operator-contract-red.log`,
`operator-inputs-red.log`, `operator-contract-1.log` and `operator-contract-2.log`.

## Fresh journey

PASS on the earlier image: the focused browser driver ran once on fresh slot 1
at 1280 and 390 px. The later fresh startup failed before the masking driver could run.
Completed views and reopened saved screenshot previews passed visual inspection.
The signed-out request returned HTTP 403. Logs were copied before teardown and
slot 1 reported free. The live pilot and owner stack were untouched.
[journey.md](journey.md) records the source, image, steps and capture limits.

Raw logs and large scanner output stay outside the repository. File names:
`red.log`, `private-marker-red.log`, `environment-red.log`,
`marker-literal-red.log`, `overlap-red.log`, `tests-verified-1.log`, `tests-verified-2.log`,
`image-build-verified.log`, `image-push-verified.log`, `typecheck.log`,
`typecheck-notices.log`, `licences-verified.log`,
`package-licences-verified.log`, `startup.log`, `colour-chunks-red.log`,
`colour-state-final.log`, `oversized-memory-red.log`, `oversized-memory-green.log`,
`repeated-markers-red.log` and `repeated-markers-green.log`.
The cancelled startup and its service logs are kept separately.

## Late main-branch update

Main advanced to `5eb8ce366` after the fresh masking journey. The second rebase
finished and kept main's personal Memory changes. The masking source files match
the earlier qualified version. The combined runtime has a new image, so the
earlier journey result remains tied to its recorded image.

- PASS: 85 focused tests twice against the combined installed image, in 56.25
  and 53.72 seconds. Both runs include the native terminal.
- PASS: production image build, installed-source and filesystem checks. All 400
  reviewed component records are unchanged; all 104 required notices were collected.
  The image and package licence gates passed.
- PASS: event catalogue, Knip, changelog and Markdown. Changed computer files
  and the updated masking browser driver passed ESLint.
- PARTIAL: an extra typed ESLint run across older infrastructure helpers found
  existing errors in `model-stub.test.ts` and `wake-latency.ts`. Their flagged
  code was not changed in this fix round. The default repository lint excludes
  those files; no lint rule was weakened.
- PASS: full workspace, package and dev-stack typecheck on the combined source.
- FAIL: fresh startup on the combined runtime. The first ordinary reply at 390 px
  failed with `model_error`; the caret timeout followed that product failure. No
  retry, longer timeout or selector change was used. The exact inner cause is
  unknown. Focused masking browser steps on this image are NOT RUN. Logs and the
  failure picture were saved before teardown; slot 1 reported free.

Main also repaired the operator contract test while this work was running.
The rebase kept main's test exactly; both focused tests passed twice again.
