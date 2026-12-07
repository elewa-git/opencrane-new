# Personal chat on a fresh development stack

Date: 7 December 2026.

## Baseline: FAIL

The product matched `5eb8ce366ca823181322da01f9f5ab46f25a9e0b`.
The checkout was `b62c29476`, which added only failing startup tests.
Slot 1 was free and the one-minute load stayed below 6 for 325 seconds before
`infra/dev-stack/claim.sh --id 1` returned `1`. Slot 2 was the live pilot
and was not inspected or changed.

With the existing sign-in credential file supplied by its path, the run used:

```sh
export DEV_STACK_ID=1
infra/dev-stack/up.sh --fresh --id 1
infra/dev-stack/down.sh --id 1
```

Startup ran the core journey automatically. Real sign-in, member creation,
computer readiness and model grants passed. The first ordinary personal message
failed at 390 px while the browser waited for the reply caret. No second message
was sent. The 1280 px chat checks were NOT RUN on this failed baseline.

The event store contained one `agent.turn_started`, one `agent.turn_failed`
and no `agent.turn_completed`. The failed event payload contained
`reason: model_error`. The server's safe log contained
`event: memory.initial_refused`, `stage: prepare`, `reason: unexpected_error`.

The Memory policy read returned `serverId: null` and `published: false`.
Initial Memory calls `mcpPolicy`, which refuses that absent policy with
`MCP context unavailable`. The log's fixed reason list did not name that error,
so it reported `unexpected_error`. The computer saved the generic `model_error`.
The private Memory directory existed, belonged to the service user and had mode
0700. No key contents were read.

The core fixture also skipped welcome. There was no `onboarding.completed`
and no personal Memory grant for the member or assistant. Publishing the policy
alone would leave that separate prerequisite missing. The repaired core fixture
finishes welcome and waits for its normal saved grants to reach OpenFGA.
No access check or grant rule is changed.

Startup and service logs were copied before teardown. Raw evidence remains outside
the repository: `baseline-up.log`, `baseline-events.json`, `server.log`,
`conversations.log`, `computer-pods.log` and `last-error.log`.
Teardown completed and slot 1 reported free.

## First repaired stack: FAIL

The product commit was `7b5e698f4`. Slot 1 was free and load remained below 6
for 326 seconds before claim. Startup, health and the separate core command passed
sign-in, welcome and personal Memory permission setup. The 390 px greeting,
streaming, reload and Stop assertions passed. Saved events showed one completed
welcome, three prepared and loaded Memory records, two completed turns and one
intentional Stop. No initial Memory refusal was logged.

The core run then FAILED at the mobile PDF answer: the model returned
“PDF reading failed.” The PDF was delivered and converted; a read inside the owned
computer confirmed the converted text contained the expected project code.
Safe checks of the native model input showed no attachment marker, converted file
path or project code. No model request body or private words were copied into this receipt.

The open-conversation read supplies no assistant kind. Turn construction used that
missing value to choose attachment rules before adding the kind checked from saved
assistant history. It therefore dropped attachments from personal Memory turns.
The correction uses that saved kind before building the frame. Shared assistants
continue to receive no attachments. The new personal test failed with an empty
attachment list before the correction; the shared case still passed.

Logs and the failed screenshot were copied before teardown. Raw files include
`repaired-up.log`, `repaired-journey.log`, `server.log`, `files.log`,
`computer-pods.log` and `last-error.log`. Slot 1 was released.
The later steps and the desktop checks were NOT RUN on this installation.

## Final fresh stack: PASS

Application source: `4e9346bfc0ca1498b5fc14acff6a704fad46d9e6`.
Free-model fixture correction: `eb21462e35a3dbe1e49f137e2f7958dabebea25b`.
Slot 1 was free and the one-minute load stayed below 6 for 328 seconds before claim.
The run used fresh data, the free model and real sign-in. Startup postponed its
automatic journey with `APPROVAL_JOURNEY_ONLY=1`; the separate command ran the
ordinary core journey without that setting:

```sh
infra/dev-stack/claim.sh --id 1
APPROVAL_JOURNEY_ONLY=1 nice -n 10 infra/dev-stack/up.sh --fresh --id 1
infra/dev-stack/status.sh --id 1
nice -n 10 infra/dev-stack/journey.sh --id 1
infra/dev-stack/down.sh --id 1
infra/dev-stack/status.sh --id 1
```

Every command selected slot 1. The existing sign-in credential was supplied by
path. No key contents were read or printed. The install was not repeated after a
harness mistake. No application code changed after this fresh start.

### Harness retries on the same installation

The first core command passed the mobile greeting, streaming, reload, Stop, PDF
answer, PDF preview and malware/type/size refusals. It then FAILED on the notes
answer. The free model mistook an earlier PDF question in the saved conversation
text for the new notes request. This was a fixture error: the uploaded PDF and
notes had both reached the computer. The new failing test reproduced that wrong
answer. The corrected fixture selects the current `New message` block.

Only `opencrane-dev-1-models-1` was restarted to load that fixture. The installation,
keys, grants, saved messages and uploaded files remained in place.
An initial restart command named a missing container and changed no service.
The corrected command used the slot-1 container listed by Docker.

The local driver `resume-core.mjs` continued the unfinished steps through the same
journey entrypoint. Its first run sent the notes question once with the original
file id. The corrected reply passed. The run then FAILED at notes preview because
the original and repeated messages each showed a card for that same file.
Selecting the card on the latest message fixed that collector error. The second
continuation retained the successful notes reply and sent neither that message
nor its upload again. It passed the remaining mobile preview/image checks, the
untouched desktop journey and every later core assertion.

Both continuations used this command, with the local driver supplied by path:

```sh
DEV_STACK_ID=1 nice -n 10 node --experimental-strip-types \
  --import "$RESUME_CORE_PRELOAD" infra/dev-stack/journey.ts --id 1
```

The driver skips only completed mobile steps. It retains the original desktop
driver and later core checks. It uses the original notes/image preview and file
count assertions. No access, spending or Memory assertion was loosened, and no
timeout grew. Raw evidence includes `final-journey.log`, `final-continuation.log`,
`final-continuation-2.log`, `model-before-fixture-restart.log` and
`continuation-selector-failure.png`. These files and the local driver remain
outside the repository.

### Final results

| Check | 390 px | 1280 px |
| --- | --- | --- |
| Ordinary personal reply, streaming, reload and Stop | PASS | PASS |
| PDF answer from converted content | PASS | PASS |
| PDF/text/image previews and no duplicate uploads | PASS | PASS |
| Malware, file type and size refusals | PASS | PASS |
| Live computer viewing and access removal | PASS | PASS |
| Private audit history and other-reader refusals | PASS | PASS |
| Spending limits and refusal after reload | PASS | PASS |

HTTP chat, reconnect without duplicate events, a forced native PDF read, computer
suspension/wake and replacement with preserved files all passed. Integration
access, token boundaries, sign-out and reauthentication passed. Both
`members --verify` and `mcp-catalogue --verify` replay commands passed.
The core entrypoint finished with exit code 0 in the second continuation.

The saved event counts were:

| Observation | Count |
| --- | ---: |
| Personal turns completed | 14 |
| Personal turns deliberately stopped | 2 |
| Personal `model_error` failures | 0 |
| Team over-budget refusals (`model_error`) | 4 |
| Initial Memory preparations and loads | 16 each |
| Completed welcome events | 1 |
| Member and own-assistant Memory grants | 4 |
| Initial Memory refusal log entries | 0 |

One of the 14 completed replies is the retained failed fixture attempt described
above. Completion alone was not treated as a passing answer. The four team failures
were the four deliberate over-ceiling checks, not personal-chat failures.
The Memory policy remained published. The small [result file](result.json)
contains these counts.

Logs were saved before teardown. Teardown completed and slot 1 reported free.
The pilot was not inspected or changed. Browser screenshots were inspected for
layout and private data before copying them into this receipt.

- [Personal reply and Stop, 390 px](chat-390.png)
- [Personal reply and Stop, 1280 px](chat-1280.png)
- [PDF answer, 390 px](pdf-390.png)
- [PDF answer, 1280 px](pdf-1280.png)

## Package comparison

The packaged installer already calls `installMemoryPolicy` after event stream
setup and before workers start (`infra/package/bootstrap.ts`). Development
startup now uses that same installer. Its tests preserve later Block and unpublish
choices and prove installation itself grants nobody access.
The package already prepares private Memory keys. Normal welcome completion grants
the member and their own personal assistant Memory access in both installations.
The missing policy setup step affects development startup, not package installation.
The dropped-attachment defect is in the shared server and affects both installation
types. The same correction applies to both. The live proof for this repair covers
development installation.
A packaged live journey is NOT RUN for this repair. The pilot is untouched.

## Source checks

- PASS: both new startup tests failed before the fix and passed after it.
- PASS: 61 startup tests twice.
- PASS: 54 policy, package-bootstrap and key-readiness tests.
- PASS: five private-directory tests.
- PASS: 34 affected frame, upload and tool tests twice after the attachment correction.
- PASS: nine free-model fixture tests twice; the new history case failed first.
- PASS: the shared restriction test failed when session settings deliberately
  treated shared work as personal. The temporary change was removed.
- PASS: development-stack typecheck, event catalogue (179 types), knip,
  Markdown, changelog, whole-stream read check, public privacy and secret scan.
- PASS: changed production and test ESLint without warnings. Infrastructure files
  are excluded by the repository's ESLint configuration.
- FAIL, corrected: the first new fixture run did not restore its readiness spy and
  aborted. Test cleanup now restores spies after each test. The focused rerun then
  reproduced the intended empty attachment list.
- FAIL, corrected: full typecheck found the fixture omitted a required property whose
  value can be `undefined`. The fixture now supplies `assistantKind: undefined`,
  preserving the failing input. The clean full typecheck then passed.
- PASS: clean full typecheck, including package and development stack. Development
  stack typecheck also passed after the fixture-only correction.
- PASS: final fresh core journey across the first run and the documented continuations.
- NOT RUN: independent review. This receipt reports only the builder's own checks.

The free model was used throughout. Real-provider spending: 0 euro cents.

The core proof completes welcome. It does not change or qualify Memory access
for members who skip welcome. The existing grant rule still requires completion.

## Review fixes

The journey remains PASS. This round changes a test fixture and extracts an existing
startup step. Product behaviour and the requirement to finish welcome are unchanged.
No fresh live journey was run in this round. No stack was claimed or changed.

The personal attachment control first failed because the fixture delivered no file.
The fixture now supplies a MinIO client whose object read returns a small readable
stream. The personal control checks the object key and the exact delivered bytes.
The shared control checks that neither object reading nor delivery occurs.
Removing only the `conversationUploads` upload refusal during an in-memory test
transform made the shared control fail: `deliver` received the shared PDF once.
The personal control still passed. The transform was removed; server source was
never changed by the probe.

`prepareMemoryPolicyAndBudget` now owns the existing policy and budget setup.
It closes its event-store connection in `finally`, including on installation failure.
Startup still calls it before starting workers. Startup shrank from 365 to 355
counted lines; the extracted function has 20 counted lines.

Checks for this round:

- PASS: 20 bridge tests twice on the final fixture.
- PASS: 61 startup tests twice; the two policy startup cases also passed after extraction.
- PASS: server and development-stack typechecks.
- PASS: changed-file ESLint with no code warnings. Repository ESLint excludes infrastructure.
- PASS: event catalogue (179 types), knip, lint:debt, changelog and Markdown checks.
- PASS: public privacy check and secret scan before push.
- PASS retained: the recorded fresh development journey. This round's live rerun is NOT RUN.
- PASS: full workspace typecheck, including package and development stack.
