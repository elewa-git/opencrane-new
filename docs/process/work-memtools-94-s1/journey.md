# Personal Memory tools

Journey on a fresh dev stack: NOT RUN on the final source.

Final source commit: `e6eba7cbe5a686e6905478b07f490d2400b87a59`.
The Memory write fix is in `4cee0978563eb06f7b4eb2387bb1acd531b2def6`.
The final journey could not start on secondary slot 1 within this run. Slot 2 is
the live pilot and was untouched. Real model spend: 0 euro cents.

## Why Remember did not confirm

FAIL before the fix: the browser saved a fact and Recall returned it at 1280 px.
Remember then returned an uncertain tool result. The assistant correctly said that
the save was not confirmed. Reading the saved events found no agent-written fact.

The signed pass and loaded-fact checks had succeeded. The diagnostic captured a
timeout in `requireRecordedGrants` during the check immediately before saving.
Remember was reading the same grant history again inside its original two-second
access check. Reading the chat and saved facts before admission had fixed an
earlier failure, but had left these repeated grant reads in place.

Remember keeps one history reader for the same original access check. Saved
events at that position cannot change, so they can be reused. Correct and Forget
keep their existing separate reads at each confirmation. Every confirmation still
checks live
permissions, current turn activity, loaded facts, watched stream positions and
the original deadline. Separate commands and separate access checks get separate
readers. No access rule, retry, sleep or timeout was changed.

PASS: the regression fails on the old code because the write-grant history is read
twice. The fixed path reads that history once and saves through the real proxy,
gateway and Memory server. Its saved fact is visible through the Memory screen API.

PASS: removing and restoring a write grant immediately before the append refuses
the write. Deliberately disabling grant-position checks allowed the forbidden save
and made the new test fail. The guard was restored before the passing checks.

## Final fresh-stack qualification

NOT RUN on the final source. The first admission check found the non-pilot slot
free before the low-load window had completed. Every check after 17:12 UTC found
the slot occupied. The final capacity wait started at 17:11 UTC and paused for the final
fixture checks. The last check at 18:22 UTC still found the slot occupied.
The required low-load window had completed at 18:20:53 UTC while the slot was
still in use. No final install was started. The waiting drivers were stopped to
leave time for the receipt and push before the owner's three-and-a-half-hour stop.
An earlier claim lost a race with another task and resumed its capacity wait.

The planned source journey uses `claim.sh --id 1`, `up.sh --fresh --id 1`, the
browser at 1280 and 390 px, and `down.sh --id 1`. Every dev-stack command names its
slot. The browser uses `completePersonalWelcome()`, which calls `approvePersona()`.
Each width uses a separate member, personal assistant and Memory scope.

| Width | Required step | Result on the final source |
| --- | --- | --- |
| 1280 px | Complete welcome and approve the persona | NOT RUN |
| 1280 px | Save a fact on Memory; Recall uses it in the chat answer | NOT RUN |
| 1280 px | Remember confirms a new fact; Memory shows it after reload | NOT RUN |
| 390 px | Complete welcome and approve the persona | NOT RUN |
| 390 px | Save a fact on Memory; Recall uses it in the chat answer | NOT RUN |
| 390 px | Remember confirms a new fact; Memory shows it after reload | NOT RUN |
| 390 px | The second member's Memory search excludes the first member's fact | NOT RUN |

The driver checks the tool result saved on the assistant computer and the saved chat reply. A successful
Remember requires `outcome: saved`. Only a fact button on Memory after a reload
counts as proof that it is visible there. A prompt or chat sentence cannot pass
that check. An uncertain write is never resubmitted.

## Local checks

PASS in the earlier broad run: 132 tests in five Memory backend/access files.
They cover Recall, Remember,
Correct, Forget, another member's scope, removed grants, Stop, replacement
computers, delayed database writes and withheld receipts. The final eight-test
personal Memory file passed twice. Its successful save uses the real clock.

PASS: the four new Memory infrastructure tests and the existing CI selection
guard passed twice. Six demo-helper tests and the real Docker-context test passed
twice. The context test checks the recursive runtime imports and refuses a missing
Memory stand-in module. It checks real Docker build inputs without building the
application image.

PASS: all 40 bootstrap tests passed twice. They require all four Memory tools to
be reviewed, allowed and priced at zero cents. The three shared-child credential
tests passed twice after the early refusal fix. Restoring the old ordering made
the new test fail: private preparation passes were signed for a shared side chat.

PASS: full repository typecheck before the Memory change; models, server and
dev-stack typechecks repeated after the relevant fixes. Event catalogue,
whole-stream read limits, knip, changelog lint, Markdown lint and README checks
passed. Knip has two existing configuration hints. Changed product and API test
code passed ESLint. Infrastructure files are outside the repository's existing
ESLint scope; their Node tests and TypeScript checks passed.

CI: PASS on final source `e6eba7cbe`. All four test shards, both fixture jobs,
the complete checks job and `ci-ok` passed in
[run 48124119949](https://github.com/elewa-git/opencrane-new/actions/runs/48124119949).
The receipt-only commit starts a separate CI run; this source verdict does not
cover that later run. No independent review verdict is claimed here. All tests, lint, typechecks and builds ran at nice 10 or lower
priority. Only this task's source services ran at normal runtime priority.

## CI fixes

The workflow now lists the three new Memory test files. The existing CI guard
first failed with those three missing files, then passed after the command was fixed.

The Docker context omitted `memory-tool-model.ts`. The stronger context test
first failed at that missing file. The explicit allow-list entry fixes the import.
The demo test also expected an older error sentence. It now checks the shared
helper's exact message. Missing and ambiguous tool lists still have to refuse.

The shared-child fixture did not answer the new Remember preparation request.
The corrected fixture checks the signed preparation request and the final call's
matching preparation id. This exposed an ordering error: shared side chats could
prepare a private Memory call before being refused. The existing shared-tool
refusal now runs before private Memory history or credentials are prepared.
The refusal, no-spending and no-forwarded-call assertions remain in place.

The first cache covered every Memory operation. CI found one regression: a
staged correction still refused member removal, but returned the wrong refusal
before a later dependency error. The unchanged test reproduced that failure.
Reusing only grants restored the correction test, but one repeated Remember test
still returned an unconfirmed result. The final change limits history reuse to
Remember. Correct and Forget keep their existing reads and refusal ordering.

PASS on the final source: the eight personal Memory tests passed twice, including
the real-clock Remember save. The unchanged staged-correction test passed twice.
One earlier verification attempt failed in fixture authentication before reaching
the correction assertion; it is not counted as a pass. No assertion or deadline
was loosened. The final runs were serial.

## Earlier failures and harness retries

FAIL: the standard journey on the reproduction stack timed out waiting for a
generic chat reply. Its startup and service logs were saved before teardown.
This was separate from the focused Memory steps. Browser Recall then passed,
and Remember exposed the repeated grant-history read described above.

The log collector initially stopped because the sanitiser refused structured
OpenFGA data. The collector was fixed to withhold that log and retain the other
safe logs, matching the existing daily launcher. Collection and the remaining
steps continued on the same install. There was no reinstall for that harness error.

FAIL: the first install after the grant-history fix reached the budget editor
but did not load its form. The focused Memory browser saved a fact, then Recall
was refused. Bootstrap fixture tests were running at the same time. They may have
slowed Recall. That cause is not proved. Remember and the second width were
NOT RUN on that install. Its logs were copied before teardown. These failures are
kept separate from the final qualification.

The planned final qualification defers the broad CORE journey using the documented
`APPROVAL_JOURNEY_ONLY=1` startup option. It reuses the existing normal sign-in,
membership, computer, model-grant and welcome checks, stopping after welcome.
The requested Memory browser steps would follow on the same fresh install. No local
fixture tests run alongside that browser. The broad CORE journey is NOT RUN on
the final source; its earlier failures are not claimed as passes.

All stacks claimed by this run were released after their logs and screenshots
were copied. The final attempt did not claim a stack.
Raw logs and native histories stay outside the repository. They include
`startup.log`, `last-error.log`, `server.log` and native conversation histories.
Earlier failed installs also exposed missing Memory routing, a model transport
that cut off preparation and full saved-fact reads during the short write check.
Those failures remain FAIL; they do not qualify the current product commit.

- [Earlier Recall at 1280 px](earlier-recall-1280.png).
- [Earlier unconfirmed Remember at 1280 px](earlier-remember-refusal-1280.png).

Browser Correct/Forget and browser grant removal: NOT RUN. Backend tests cover
those operations. Real-model judgement and a packaged live install: NOT RUN.
The free stand-in drives the real tool transport and uses actual returned facts
and saved receipts.
