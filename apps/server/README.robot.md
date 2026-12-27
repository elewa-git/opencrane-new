# Server

Both the models process and personal Memory tools use
`@opencrane/isolation-qualification/deployment` to check the running installation.
Keep the final check on the same target and saved result.

The group routes call `groupCommand` in People. Keep session selection and HTTP errors here.

## Built-in Memory delivery

The models process reads `MEMORY_MCP_UPSTREAM` and `MEMORY_MCP_GENERATION` together.
The [route validator](../../libs/tools/dispatch/README.robot.md) checks the destination.
The process keeps that fixed Memory route both at startup and when reviewed remote routes
change. The server uses the same generation to refuse passes for another backend.
The models process needs the existing `TOKEN_SIGNING_KEY_FILE` to sign each short
Memory pass. Missing destination or generation refuses startup when either is set.

## Model launch settings

[Launch settings](src/models/launch/README.md) keep the model route and the fixed
Memory destination separate. When the organisation has configured neither a
provider directory nor an explicit key, the legacy route resolves
`.keys/.openai-key` from the installation root. The [package image](../../infra/package/Dockerfile)
copies the checkout to `/app`, so the same path becomes `/app/.keys/.openai-key`.
The [path test](test/models/startup/model-key-location.test.ts) checks the selected
location without opening a key. Managed calls still refuse a configured fallback key.

## Personal ChatGPT sign-in

After the [session and origin checks](src/providers/README.robot.md#personal-chatgpt-link),
Server uses [Models](../../libs/models/chatgpt/client/src/plan-client.ts)
to sign a member-specific command for the private models process.
Both a private status read and an eligible member’s chat offer can return current
plan windows and manual reset counts.
Only the models process reads `CHATGPT_LINK_CONFIG_FILE` and the private credential
directory. See [setup](../../libs/models/README.robot.md#chatgpt-account-linking).

The [models process](src/models-main.ts) calls
[personalPlanOptions](src/models/launch/models-route.ts)
with the environment alone. A configured account can link, but the process has no
Responses provider for personal calls. In packaged mode the configured directory
must be `/var/lib/opencrane/chatgpt-secrets/keys`. Only offline tests pass a provider
to the same function. No environment setting selects the test provider.

The [offline turn test](test/models/plans/personal-plan-turn.test.ts) sends a signed-in member's
[private message](src/chat/README.robot.md) with `useChatGptPlan: true` and the selected
offer ID. Models confirms that offer before the server saves the message. Only the private creator using their
own assistant can start this turn. With managed calls enabled, the personal choice
keeps its own model and carries no company provider binding. The browser cannot supply
`chatGptPlanRef` or read it in the receipt or displayed message. A provider that
only supports account linking never offers a trial or a personal payer. The composer
uses the same message route for an explicit trial and a later plan selection.
The signed availability read can identify a refused or unconfirmed reply on a
trial or a tested plan. It returns no provider message or suggested retry time.

## Personal key settings

[The route](src/integrations/personal/personal-key-routes.ts) authenticates the member.
[Startup](src/main.ts) enables saves only with connection custody and the
[private Gateway client](../../libs/tools/credentials/verification/README.robot.md).
Keep OAuth configuration independent. An absent verifier or a read-only restore
disables key saves. No direct MCP call is available as a fallback.
[Personal keys](../../libs/tools/credentials/personal/README.robot.md) checks
the profile and stages the candidate only after Gateway returns a verified subject.
Read the [assistant list](../../libs/tools/credentials/consent/README.robot.md)
from the saved selection. Preserve an explicit empty list in the settings reply.

## Personal tool choices

The [personal tool API](../../docs/api/tool-permissions.md) reads and changes
only the signed-in member’s choices. For a change, pass the verified member id,
server id and [checked choice](../../libs/protocol/tools/personal/README.robot.md)
to the [Tools command](../../libs/tools/catalogue/README.robot.md#personal-tool-choices).
Check membership and origin first. Parse the server id and require an empty
query before reading the body. The [route tests](test/tools/access/my-tools.test.ts) check
the order even when both the query and the body are invalid.
The bridge applies the member’s Allow, Ask or Block choice before offering tools. The models process checks that choice when deciding calls.
Admin Ask and Block still apply, and person/assistant grants remain required.

## Approved assistant identity

The chat bridge receives `readApprovedPersona` from the configured onboarding
service. It reads the approved revision from encrypted personal history and checks
the assistant owner and current membership. Only personal Memory-free turn frames
carry `approvedPersona`. Every frame names its saved `assistantKind` so the computer
can choose its personal or shared instructions. The persona is bounded by the
existing 4 KiB `memoryTextSchema`; it supplies identity, not Memory access or tools.
Persona history loads before the turn-start access deadline. Private Memory turns,
shared turns, routine admission and the deployment qualification gate stay unchanged.

## Session defaults for the browser

Authorised conversation list replies keep their existing fields. The browser derives
its composer default from the saved assistant kind through `sessionDefaults` in
`libs/protocol`. Personal sessions start memory-free and shared assistant sessions
start restricted. Turn admission separately checks memory qualification and any
requested override. The browser default grants no access.
Session creation and subchat request review use the shared payer comparison and
select their assistant fields from `sessionAssistantSchema`, keeping their earlier validation.

## Hosted catalogue capture

[Tools](../../libs/tools/hosted/capture/src/hosted-capture.ts) takes an admitted pinned image and exact observed
Pod run from a trusted checked discovery transport. It records the start before
requesting `server/discover` and every `tools/list` page. It rechecks the workload
and admission before saving the bounded snapshot. A lost append reply is recovered
only by the original event reference. No production hosted transport calls this
function yet; hosted dispatch and fresh-install qualification remain NOT RUN.

## Standalone desktop fixtures

The screenshot and Kubernetes desktop fixtures share one start command. It opens
a pipe for the terminal and leaves it open, so the window keeps its idle message
without an assistant. The screenshot fixture uses `COMPUTER_TEST_IMAGE` when supplied,
as the other computer fixtures do. `uploadComputer` can also supply a dummy
environment when a test needs to check the computer’s own secret values.

## Command activity reports

[Report handling](src/chat/reports/reports.ts) uses `ComputerReportType` from
`@opencrane/events-conversations-reports`. Only Server may record a turn
admission on the computer stream.

Turn failure reports use the shared reasons in
`@opencrane/events-conversations-reports/failure-reasons`. The server saves `model_output_limit`
when Codex reaches its response length limit. It saves `model_access_refused`
when the computer reports a refused model grant. Older `bridge_interrupted` reports
remain readable. Reports cannot carry raw native errors.
`test/conversations/turns/admission/turn-failure-report.test.ts` checks recording, duplicate reports and history.

The server checks the bridge's optional command activity label against the event
catalogue before saving it. Older bridge reports without a label remain valid.
The conversation feed sends the same fixed label to authorised chat readers.
When the bridge supplies a masked preview, `agent.command_ran` stores it as
`view.preview`. Member history and live chat display it after their usual
participation check. Audit and admin views omit the view.

## Retained Ask call read

The server installs a live reader from its bridge watcher. It queries only an
already connected computer using the authenticated WebSocket. Each request has a
random read id and a 1.5-second receipt limit. Replies must match that request,
computer and generation. A missing socket, reply or valid binding returns no signal.
Bridge startup and the HTTP routes share one chat options object, so the installed
reader reaches the status route. `test/process/startup/main-retained-call.test.ts` checks that link
through the production entrypoint.
The public GET still checks saved history and current participation before replying;
it never sends call bytes or wakes a computer. The retry POST checks the saved
non-dispatch proof and this reader's live signal before its one conditional append.
The bridge then wakes the held response; it sends no request bytes itself.

## Chat write replies

Use [ChatOptions](src/chat/options.ts) for the route settings and
[Chat commands](../../libs/conversations/commands/README.robot.md) for
submitted fields. The [route](src/chat/routes.ts) sends the same reply for
a message, a preference, a participation change or a request to close a chat.
An `appended` result returns the receipt with HTTP 200. `unavailable` returns
HTTP 503 and other write refusals return HTTP 409. Only the status is public
when a write fails. Keep the cause and recovery details out of the body.

## Closed chat private process recovery

`src/chat/commands/close-cleanup.ts` keeps an admitted restricted turn pending while its
original computer is ready and no `agent.private_exited` record exists. A saved
terminal or Stop send alone cannot complete this check. The bridge checks a saved
computer binding when one exists. It also accepts an exit that overtakes the separate
start save, but cleanup requires the later restricted start before using that exit.
Cleanup also checks the report's computer id against the original turn start.
The report has no reply text or credential. Loss or replacement of the original
computer generation is separate evidence that the old process cannot keep running.
This also settles a turn whose computer ending was saved before that loss.
Routine preparations keep their separate ending rules.
The event stays out of the public conversation feed. A fresh watcher reads these
saved records and repairs missing turn endings through the existing commands.

`test/computers/control/bridge/bridge-control.test.ts` covers the pending and saved-exit states with event
store fixtures. The public close route now saves the same event.

For people, read [README.md](README.md) first.

The [personal-key API](../../docs/api/personal-keys.md) includes the owner’s
assistant consent on the existing choice stream. The chat readers and final
credential release share the models consent decision.

## Server process protection

`src/main.ts` starts [Server protection](src/service-protection.ts) before opening
connections or delivery buffers. It takes the `serverDelivery` role from
`@opencrane/isolation-protection/roles`. After `@opencrane/isolation-protection/service` verifies
the process, Server opens its own abstract socket. The local socket returns only a fresh challenge
and the helper's current fixed result. The qualification runner checks Linux peer
credentials and process identity around the reply. Development runs without the
native helper expose no protection socket. Memory admission remains disabled.

## Writer closure

`WriterSlot` admits one saved lease per server process. It checks access and the
saved computer generation while the socket is active. Input is shut before Return
or end reads the computer stream. Each accepted send is tracked until its transport
callback settles. The earliest access, lease or original deadline closes the slot
and aborts queued sends, even while a refresh read is stuck. A transport callback must
honour its abort signal before forwarding delayed bytes. The internal end command
waits at most two seconds for local sends and a separate computer-side input-drain
receipt. Without both, it saves
`takeover.closure_unknown`; a missing or failed append leaves input closed and work
paused. A proved `takeover.ended` stores the exact reason. Only proved Return sets
`canStartNewWork`; current turn admission still requires a later checked start path.
An identical end command reads its saved result after a lost reply. An unknown
closure saves the requested end reason to check retries; it is not proof that input
reached the computer. Changed retries are refused.
The public writer route remains disabled. This internal callback does not yet supply
live Pod closure proof, so no physical closure or restart qualification is claimed.

## Assistant service wait signal

`DEV_DISPATCHER_READY_FILE` is set only by the development stack. The server reads
its PID marker and checks that process is alive before it sends `dispatcherReady`
through authorised chat history and live updates. Missing and stale markers report
`false`; an unset path reports `true`. The marker path, PID and upgrade command never
enter the browser reply. The chat folder guide records the delivery path.

## Private work during bridge shutdown

The bridge watcher closes its computer sockets as soon as shutdown is requested.
It then waits for outstanding control, report and Stop checks. A slow event-store
read cannot keep a private turn connected during that wait. Computers cancel their
private turns and clear private reply buffers on connection loss. Ordinary
memory-free turns retain their existing recovery behaviour.

`test/conversations/bridge/replay/shutdown.test.ts` holds a computer read open while shutdown starts.
It checks grant removal before releasing the read, refuses later private output,
checks saved reports and replays the computer journal through a fresh socket.
This is a local fixture check. Native memory admission stays disabled. Fresh-install
recall qualification is NOT RUN. No access deadline or event contract changes.

## Bounded routine presence in member reviews

[Routine outcome checks](src/routines/recovery/routine-success.ts) use the
[company release schema](../../libs/events/tools/credentials/README.robot.md#release-for-one-request)
for already recorded calls. This check cannot start a new routine.

Member inventory excludes routine references and category aggregation from its member
index query. It calls `providerRoutinePresence` from `@opencrane/projections-routines/presence`.
The [routine presence check](../../libs/projections/routines/README.robot.md#routine-presence-for-member-and-provider-reviews)
reads one indexed position and checks the category position, checkpoint coverage
and generation. No routine payload is read.
Caught-up empty history reports `absent_on_version`; any saved routine, including
legacy or retired records, reports `unsupported_history`. Uncertainty reports
`unavailable`. Neither unsupported nor unavailable reviews permit removal.
The review hash includes routine position and generation. Its final current check
checks those values again, including immediately before removal. Existing connection,
member index and retained-history completeness checks remain required.
Preparation has ten seconds. The route checks current admin access once afterwards,
including when preparation fails or expires. Private error text is never returned.
Tests: `test/people/inventory/member-routine-presence.test.ts` and the existing inventory/removal suites.
Routine counts, ownership transfer and firing remain later work.

## Spending Stop retries before approval settlement

`bridge-budget-stops.ts` deliberately resends an unfinished budget Stop after
1,000 ms, measured with `performance.now()`. Ordinary polling and approval
settlement share the same sent-time map. Sending a frame does not prove that the
computer stopped. Each resend has the same conversation, turn, reason and stop id.
The computer may repeat its interrupt request; dropping access again leaves the
turn stopped and does not grant access or create another saved stop request.

`test/conversations/bridge/replay/approval-wake.test.ts` keeps all four computer/approval read-delay combinations.
It checks every captured Stop and settlement, including frames received during startup.
It requires Stop before settlement, identical retries for the same turn, one cancelled
reply and one saved cancellation. It rejects Stops for any other turn at any time
and any additional command for Alice after the saved Stop is prepared. It observes
two later watcher polls before checking the result. An extra case holds approval history until Stop arrives,
then advances the monotonic clock by one second while real service timers continue.
This reproduces the original extra Stop without waiting for a retry timer.
`test/budgets/stops/bridge-budget-stop.test.ts` repeats the exact Stop over the real computer
channel and checks that only its turn is interrupted, no access is granted again,
the other turn can renew and finish, and there is still one saved stop request.

[Own checks and every load run](../../docs/process/evidence/ci-flakes-14.md).

## Takeover approval cancellation

Bridge approval entries include the computer stream position in their change check.
Before settlement, the connected bridge sends its local work gate. If it cannot send
the gate, the entry stays pending. A changed computer position retries the read.
Append outages send no successful cancellation; reconnect reads the original approval.
The existing independent pause deadline watcher is unchanged. This work adds no scan
of offline waits, reservation release, writer, lease, return or recovery command.
Takeover remains disabled. Fresh-install qualification is NOT RUN.

## Tool history and the shared request deadline

Ordinary MCP decisions locate their conversation records through the conversation
projection, then read those saved events and later unprojected activity before taking
the access snapshot. Earlier messages are represented by the latest message needed
for approval cancellation. History and access keep the same two-second request deadline. The gateway keeps its
original two-second authorisation timeout. Managed-model and memory preparation keep
their existing separate deadlines, including memory's fifteen-second gateway wait.

`test/tools/integrations/integration-access-gateway.test.ts` checks an ordinary tool call, 2,100 ms spent
on history, and 1,900 ms on history followed by 200 ms on access. It advances the
monotonic clock while real service timers keep running. The ordinary call must send
once. Both over-budget calls must return 503 with one saved refusal, no remote
connection and no reservation. All require the bounded conversation read to precede access reads.

[The investigation](../../docs/process/evidence/ci-flakes-8.md) records the
main-branch comparison and own checks.

## Ownership at startup

If Server cannot create the first owner list, owner commands stay unavailable.
[Startup](src/main.ts) reports `Ownership seed unavailable` with the operation
`ownership.seed`. The [logging checks](../../libs/observability/sanitisation/README.md)
keep the original error for operators and omit unsupported values. Sign-in stays
available and `/healthz` still returns only the service status.

## Provider access during startup

Provider routes return HTTP 425 with `{ status: 'access_applying' }` when the existing
membership check throws `AuthorityApplying`. This includes a saved `ownership.seeded`
event whose OpenFGA receipt is missing. The create has not reached its append at that
point. A create can repeat the original input and command id. The Models page
lets the person submit a fresh chat default choice after this reply. Membership, admin permission and applied-event checks run on every
attempt. Unavailable dependencies still return 503. A lost or uncertain write
requires reading the result for its original command id.
The [provider request contract](src/providers/README.robot.md#chat-default) lists
the positions needed to set or move the chat default.

`test/models/access/provider-startup.test.ts` uses real NATS, PostgreSQL and OpenFGA. It withholds the
ownership receipt while the Owner already has admin permission. It checks 425 without
a create event, then 404 after ownership applies, then one accepted create on repeated
submission. See [the provider API](../../docs/api/providers.md#evidence-and-recovery).
The [startup check](../../docs/process/demo-provider-start.md) records local results and limits.

## Memory race scheduling

`test/memory/facts/correction.test.ts` pauses the first correction at append, then reads the second
request's history at the old revision. It lets the first request finish before
returning that history. The second request must return 409 with no second append.
Without this ordering, Forget can reach the occupied member/scope slot and receive
503 `memory_busy`, as the existing admission contract requires. No production
limit is changed. A separate correction test keeps the first append held until
the second HTTP response returns 409. Removing the `MemoryBusy` to `MemoryConflict`
guard makes that test fail with 503. It also checks one append and the new key.
[Own checks and the other 503 causes](../../docs/process/evidence/ci-flakes-3.md).

## Child retry tests and duplicate messages

The four tests that retry after the JetStream duplicate window use private
fixtures with a two-second window. The retry-command test also uses this window
to check that an old worker cannot save a failure after a newer attempt starts.
`test/support/process/events/duplicate-window.ts` checks that normal creation used 120 seconds,
then updates the empty private EVENTS stream through the NATS test connection.
Production still uses 120 seconds; there is no new production setting. Other
tests keep the normal window except for their individual expiry cases. The shared
`child-fixture.ts` and `child-summon.ts` helpers accept the prepared NATS fixture,
so setup saves its first event after the window is set.

Each shortened test publishes the same valid event twice and checks that NATS
stores it once. It then repeats that publish until NATS stores a new message,
with a five-second limit. Only then does it retry the child command and check
the saved result. The probe uses its own assistant subject and does not change
chat history or the permissions rebuilt by the tests.

NATS 2.15.0 resets an active duplicate-expiry timer before changing its window.
The timer can run between those steps and schedule its next check using the old
120-second value. Publishing checks the saved duplicate ids; it does not expire
them itself. A reported two-second configuration can therefore still suppress
the probe after five seconds. Setting the window on an empty stream avoids this
race because the first message starts the timer afterwards. The helper refuses
populated streams. `test/process/duplicate-window.test.ts` checks that refusal leaves the
original configuration and saved event intact. It also checks that the wait ends
with two identical events at different saved positions.

The relevant source is NATS 2.15.0's
[configuration update and duplicate-expiry timer](https://github.com/nats-io/nats-server/blob/v2.15.0/server/stream.go).

A disposable diagnostic reproduced this ordering with the same NATS binary. It
changed an active 120-second window to 100 ms, then published and checked storage
every 25 ms. On attempt 85 the reported window was 100 ms but the repeat still
had position 169 after 569 ms. Restarting NATS with the saved configuration let
the same repeat become position 170 immediately. The diagnostic was removed;
its own logs are `/tmp/ci-flakes-5-timer-diagnostic-2.log` and
`/tmp/ci-flakes-5-timer-proof.json`. It touched no shared service or dev stack.
The failing-first commit `e48a63bc5` fails because the old helper accepts a
populated stream. Its other test already passes the stored-repeat check.

### Own duplicate-window checks, 23 October 2026

All commands used `nice -n 10` and the supplied `PG_TEST_URL` at port 55432.
The tests used private NATS, disposable databases and OpenFGA. The root suite and
fresh-install journeys were NOT RUN. No access check, timeout or dependency changed.

- Expected FAIL: test-first commit `e48a63bc5` accepted a populated stream.
- PASS: the five affected test files twice: 105 tests in each pass.
  The first pass also ran all 438 unchanged event security tests: 543 total.
- PASS: typecheck, event catalogue, Knip and changelog validation.
- PASS: full lint. Its first attempt had a setup error because ESLint listed the
  temporary diagnostic before it was removed. The clean rerun passed.

The target case ran 30 times in order, each in a new Vitest process. A separate
companion process ran alongside it. Companion 1 supplied the second five-file
pass; later companions ran all 31 child-first-input tests. Each companion finished
before the report was written. No failed test was retried.

| Run | Result | Wall time (s) | Overlapping companions |
| --- | --- | --- | --- |
| 1 | PASS | 25.21 | 1 |
| 2 | PASS | 24.46 | 1 |
| 3 | PASS | 25.28 | 1 |
| 4 | PASS | 27.50 | 1 |
| 5 | PASS | 28.59 | 1 |
| 6 | PASS | 27.20 | 1 |
| 7 | PASS | 26.78 | 1 |
| 8 | PASS | 24.26 | 1 |
| 9 | PASS | 24.21 | 1, 2 |
| 10 | PASS | 27.56 | 2, 3 |
| 11 | PASS | 30.41 | 3 |
| 12 | PASS | 24.58 | 3, 4 |
| 13 | PASS | 23.34 | 4 |
| 14 | PASS | 24.94 | 4, 5 |
| 15 | PASS | 34.09 | 5 |
| 16 | PASS | 36.28 | 5, 6 |
| 17 | PASS | 31.62 | 6 |
| 18 | PASS | 33.53 | 6, 7 |
| 19 | PASS | 34.73 | 7 |
| 20 | PASS | 35.64 | 7, 8 |
| 21 | PASS | 33.33 | 8 |
| 22 | PASS | 37.35 | 8, 9 |
| 23 | PASS | 31.43 | 9 |
| 24 | PASS | 31.76 | 9, 10 |
| 25 | PASS | 30.78 | 10 |
| 26 | PASS | 32.02 | 10, 11 |
| 27 | PASS | 31.17 | 11, 12 |
| 28 | PASS | 32.29 | 12 |
| 29 | PASS | 25.57 | 12, 13 |
| 30 | PASS | 27.32 | 13 |

| Companion | Result | Tests | Wall time (s) |
| --- | --- | --- | --- |
| 1 | PASS | 105 | 212.26 |
| 2 | PASS | 31 | 48.04 |
| 3 | PASS | 31 | 50.69 |
| 4 | PASS | 31 | 46.10 |
| 5 | PASS | 31 | 64.97 |
| 6 | PASS | 31 | 60.10 |
| 7 | PASS | 31 | 65.79 |
| 8 | PASS | 31 | 69.22 |
| 9 | PASS | 31 | 60.14 |
| 10 | PASS | 31 | 57.89 |
| 11 | PASS | 31 | 59.59 |
| 12 | PASS | 31 | 57.11 |
| 13 | PASS | 31 | 46.25 |

Logs are `/tmp/ci-flakes-5-changed-1.log`, `/tmp/ci-flakes-5-repeats.log`,
`/tmp/ci-flakes-5-repeats/target-NN.log` and
`/tmp/ci-flakes-5-repeats/companion-NN.log`. The first companion log is
`companion-01-changed-2.log`. `results.json` in that directory records every
start, finish, wall time and result. Check logs use `/tmp/ci-flakes-5-` followed
by `lint-final.log`, `typecheck.log`, `events.log` and `changelog.log`.

### Retry setup correction, 23 October 2026

The retry suite still shortened the window after `summonFixture` saved eleven
events. The local baseline reproduced the setup failure from the empty-stream
guard, with all 25 retry tests skipped. The suite now creates the short-window
NATS fixture before passing it to `summonFixture`. The guard and all assertions
remain unchanged. This correction changes test setup only.

The call-site search covered `shortenDuplicateWindow`, `shortDuplicateWindowFixture`
and `summonFixture` throughout the repository. The other shortened fixtures already
set the window before saving events. The selected files are `child-first-input`,
`child-recovery`, `child-requests`, `child-retry`, `child-summon` and `duplicate-window`.

Own checks after rebasing onto `76238ab8c`:

- Expected FAIL: the unchanged retry suite refused the eleven saved events during setup.
- PASS: all six selected test files twice, with 131 tests in each run.
- PASS: full typecheck, event catalogue and full lint, including Knip and changelog
  validation. ESLint reported zero errors and 25 function-length warnings.

Both test runs used `nice -n 10`, one worker and
`PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres`.
The full root suite and fresh-install journeys were NOT RUN.
Logs are `/tmp/ci-flakes-5-before.log`, `/tmp/ci-flakes-5-tests-1.log` and
`/tmp/ci-flakes-5-tests-2.log`. Static check logs use `/tmp/ci-flakes-5-fix-`
followed by `typecheck.log`, `events.log`, `lint.log` and `changelog.log`.

Main advanced during validation with computer test and documentation changes.
The final rebase onto `3a3202909` completed. Comparing the PR patch before and
after that rebase found identical bytes. The server test code is unchanged.

### Earlier short-window checks

Own checks, 22 October 2026, based on `8a334f3ee`, with Node 22.23.3:

- Test-first commit `c3b0b0976`: all four selected cases failed because the
  stream still had the normal 120-second window.
- PASS: the first complete four-file run passed all 102 tests.
- FAIL: the second run passed 100 of those 102 tests. Child review returned 503
  instead of 200 in `keeps outage queued then completes missing saves` and
  `hides failed status like an unknown request for removed`. These were not retried.
  The untouched baseline also failed nine recovery cases, including the latter.
- PASS: all four shortened cases passed in both complete runs. The second run
  also passed all 438 event security tests.
- PASS: removing the saved-failure guard made the shortened recovery case fail
  with six records instead of five. The production file was restored afterwards.

The table shows seconds from each JSON report's file start and end times. It
excludes initial file setup. All three batches used two workers and `nice -n 10`
on the same busy host, with disposable NATS, OpenFGA and PostgreSQL databases.
The throwaway PostgreSQL container and its volumes were removed afterwards.

| Test file | Before | After, first run | After, second run |
| --- | --- | --- | --- |
| child-recovery.test.ts | 292.22 (FAIL) | 184.62 | 202.34 (FAIL) |
| child-first-input.test.ts | 169.85 | 58.45 | 56.76 |
| child-summon.test.ts | 167.26 | 46.20 | 57.01 |
| child-requests.test.ts | 144.68 | 24.34 | 28.78 |

The recovery times include failed cases, so they are not a successful-run benchmark.
Local reports are `/tmp/ci-test-waits-before.json`,
`/tmp/ci-test-waits-after-1.json` and `/tmp/ci-test-waits-after-2.json`.
The red and mutation reports use the same prefix with `red` and `mutation`.
Full root tests and fresh-install qualification: NOT RUN.

### Recovery fixture cleanup

The recovery tests share two teams. Their old cleanup added Alice to both teams
again after every case, even when neither membership had changed. Later checks
then reread those extra events and checked each OpenFGA receipt within the same
two-second access deadline. The 503 happened when that deadline expired before
reading participation. The shortened duplicate window uses a separate fixture.

Cleanup now reads the saved team membership and restores Alice only after a
removal. It still applies each restoration through the normal event and permission
handler. The product deadlines, access checks and existing assertions are unchanged.

Own checks for this fix, 22 October 2026:

- PASS: the unchanged recovery file passed 35/35 during diagnosis. The fault
  depends on time spent checking receipts.
- Expected FAIL: test-first commit `ff6e477c3` showed that two cleanups without a removal
  added four events. The regression passed after the fixture fix.
- Expected FAIL: a temporary diagnostic ran 30 old cleanups and added 35 ms to
  each OpenFGA receipt lookup. Child review returned 503 after 67 receipt checks
  and 3.15 seconds. Its captured `TimeoutError` came from the participation read
  in `chat/access.ts`, using the deadline from `chat/child-requests.ts`.
- PASS: the same diagnostic returned 200 with the fixed cleanup. The temporary
  diagnostic and error logging were removed afterwards.
- PASS: full typecheck, event catalogue check, knip, changelog lint and all 438
  event security tests. Every command ran under `nice -n 10`.
- PARTIAL: the first full-lint attempt was stopped to use CI's 6 GiB Node
  heap allowance. Its log is `/tmp/ci-test-waits-fix-lint-default-heap.log`.
- PASS: full lint completed with `NODE_OPTIONS=--max-old-space-size=6144`.
  ESLint reported zero errors and 24 warnings in unchanged files. The final log
  is `/tmp/ci-test-waits-fix-lint.log`.

The four complete files then passed three consecutive runs under load. All used
`nice -n 10`, two workers, Node 22.23.3 and a throwaway PostgreSQL database set
through `PG_TEST_URL`. Every fixture kept its normal access and money checks.

| Run | Four changed files | Other test run |
| --- | --- | --- |
| 1 | PASS: 103/103 | FAIL: memory and chat access, 306/307 |
| 2 | PASS: 103/103 | PASS: recovery, 36/36 |
| 3 | PASS: 103/103 | PASS: recovery, 36/36 |

The first other run passed all 240 memory tests. Its unchanged
`chat-access-regression.test.ts` failed the long-session socket timing assertion:
2767.61 ms against a limit of 1500 ms. It was not retried or changed. That run
continued alongside runs 2 and 3, each of which also had its own recovery process.
The four-file sequence passed; the extra load-test results remain PARTIAL because
of this performance failure.

The file times below use the JSON reports' start and end times, excluding initial
file setup. They are local timings under load, not measured CI savings.

| Test file | Run 1, seconds | Run 2, seconds | Run 3, seconds |
| --- | --- | --- | --- |
| child-recovery.test.ts | 89.49 | 141.33 | 128.76 |
| child-first-input.test.ts | 36.36 | 73.16 | 50.17 |
| child-summon.test.ts | 31.91 | 38.63 | 42.99 |
| child-requests.test.ts | 19.51 | 24.66 | 24.38 |

Reports use `/tmp/ci-test-waits-fix-changed-<run>.json` and
`/tmp/ci-test-waits-fix-load-<run>.json`, with runs numbered 1 to 3. Their matching
`.log` files contain the command and output. The throwaway PostgreSQL container
and its volumes were removed after all test processes finished.

The diagnostic logs are `/tmp/ci-test-waits-fix-diagnostic.log`,
`/tmp/ci-test-waits-fix-red.log`, `/tmp/ci-test-waits-fix-green-focused.log`,
`/tmp/ci-test-waits-fix-cause-before.log` and
`/tmp/ci-test-waits-fix-cause-after.log`.

## Child activation test setup

The activation suite prepares its private NATS stream with the two-second duplicate
window before `summonFixture` saves any events. The empty-stream guard stays in place.
Shortening the window after setup fails because the fixture has already saved eleven
events. This change affects test setup only.

The call-site check covered both new activation test files and all duplicate-window
helper calls. The event-schema tests do not use NATS. The child-summon expiry case
already prepares its NATS stream before creating the fixture.

## Test dependencies

`test/conversations/turns/recovery-stop.test.ts` checks restart recovery with the real journal, runner,
report writer and browser transcript. Other integration tests use the computer and
operator test helpers. The demo tool and development stack tests read the
[public catalogue](../../libs/agents/catalogue/src/discover.ts) directly.
Tests cannot import another application’s source directly.

`test/identity/write-routes.test.ts` records routes through Fastify's `onRoute` hook and
waits for `ready()` to include routes declared inside plugins. It calls the same
`registerRoutes` function as `buildServer`. Each session write route is tried
without a session, with another organisation's session and as a signed-in
non-member. The request body fills required fields from the route's Fastify JSON
schema. Routes without a schema receive an empty object, except for the personal
ChatGPT route. Its handler validates the action before checking membership, so the
test sends a valid disconnect request to reach that check. A schema-required test
route also checks that body validation lets the request reach its access refusal.
Every covered request must return 401 or 403 and leave the latest event log
position unchanged. Commented lists name excluded routes and requests: public and
service-token routes, live viewing without a desktop connection, signed-in requests
without memory or file services, and non-member requests whose bodies are parsed
before membership without a Fastify schema. These exclusions do not prove access.
The last group still checks missing sessions and wrong-organisation sessions.

### Provider drain replay checks

The drain replay test compares every provider row and field in primary-key order.
It first rearranges the live table's physical storage with PostgreSQL `CLUSTER`.
This checks that replay keeps the same content even when database maintenance changes
where rows are stored. Neither query relies on the order of physical storage.

## Saved turn failure reasons

The bridge report reader accepts `stop_interrupted`, `model_error` and
`bridge_restarted` in the existing `reason` field and saves them unchanged.
A restart failure stays visible even if a Stop request was saved before the crash. Reports from older bridges
that omit a reason still save `bridge_interrupted`. Repeated reports keep the
original digest check. `tool-reports.test.ts` checks both saving and duplicates.

## Report delivery after a connection closes

The server finishes saving reports already accepted into its bounded bridge queue
after the connection closes. A later connection resumes from that saved position.
The queue still refuses more than 64 reports or 1 MiB per conversation. Report
validation, ordering and conditional writes remain required. The regression test
`test/conversations/bridge/pressure/bridge-pressure-recovery.test.ts` holds a write while the queue fills and
checks that all 64 accepted reports are saved after the connection closes.

## Closed chat cleanup

The bridge polls closed agent sessions as well as open ones. It reads the saved
conversation and computer events on every needed pass, including after a restart.
`chat/commands/close-cleanup.ts` gives each waiting input a stable system
`agent.turn_failed` with reason `conversation_closed`. An admitted turn gets a
conversation-bound Stop while its original computer is ready. The Stop retries
after an uncertain send; it does not send the input again or wake a suspended
computer. A saved loss or replacement of the computer generation allows the
server to record failure. Terminal agent reports and `computer.turn_closed` are
repaired independently, using conditional appends. The existing computer turn
check prevents idle suspension before its ending is saved. The close route
saves the same event used by cleanup. Confirmed Codex thread unload remains
for a later change.
Each pass handles at most 32 inputs or one second of work. It keeps its next input
position for the following pass. Queued cancellations share one conversation history
read and one computer history read per pass, except after a concurrent append forces
a fresh read. A small computer stream position check before each queued cancellation
stops the pass if a turn could have started since that shared read. Recovery of
computer endings uses the same action and time limits.

The progress cache checks one indexed position that includes both
`conversation-<id>` and older `participation-<id>` close events. An older close
therefore starts cleanup on the next pass, even if the running turn changed nothing else.
It keeps a settled chat cached when only the computer changes. A new saved
computer turn start still checks that chat again, so a late start can receive Stop.
The separate Stop watcher uses that same position, so an unchanged older close
does not make it reread the whole chat on every poll.
When cleanup ends a queued turn before its start report arrives, the chat summary
remembers that the system wrote the failure. `turnCommand` then saves a failed
`computer.turn_closed` with the reported thread and requester. The shared bridge
accepts only the matching terminal failure; other shared output still needs an
admitted start.

`test/computers/control/bridge/bridge-control.test.ts` uses NATS, PostgreSQL and OpenFGA to check waiting
inputs, repeat passes, legacy close detection, terminal repair, Stop retry and a
lost computer. `test/conversations/shared/shared-assistant.test.ts` checks the delayed shared start and
terminal failure on a real bridge, followed by another chat on that connection. Spend
reservations still follow their existing call reports; cleanup writes no budget
event. Fresh-install qualification: NOT RUN.

## Child origin GET

Server registers `GET /api/conversations/:conversationId/origin` in `registerChatRoutes`
and calls [Conversations](../../libs/conversations/children/publication/src/origin.ts).
The [API contract](../../docs/api/group-chats.md#child-origin)
defines the strict linked and restricted replies. Session and active membership checks
precede creation and source reads, which share a separate ten-second deadline.
The source uses `readEventAt`; it must match the saved id, type, silo and parent id.
Child and parent participation checks follow, without an `authorityFence`.
Only a visible source allows the
[list reader](../../libs/conversations/history/public/src/list-summary.ts) to read a title.
Errors carry no parent details. `test/conversations/children/requests/child-origin.test.ts` uses real NATS, PostgreSQL
and OpenFGA, including permission outages, delayed reads, removal and unchanged state.
Fresh-install qualification is NOT RUN.

## Closed chat display (P4-6 PR 4b; Part of #88)

The [history route](src/chat/live/history.ts) and its socket helper use
[Conversations](../../libs/conversations/history/public/src/rows.ts)
to prepare rows. For HTTP, `loadHistory` reads the join facts and the page
before Server checks current access once with `requireMember`.
It displays prose only after that check. Join changes refuse the loaded page. No conversation
stream enters an authority fence. Socket access polling remains independent of loading.
The conversations reader returns up to 100 visible rows, scanning past late execution,
approval and publication rows and later duplicate closes. Socket delivery advances
through a completely scanned page, including hidden rows, so an idle closed chat
does not keep rereading its last page.
Human row positions and current history bounds stay unchanged. The list reads the stored
`conversations.closed` flag, which late terminal reports cannot reverse.
Shared-child read acknowledgements use participant access, including inherited parent
access streams for the write check, rather than private-session ownership.

`test/conversations/access/permissions/children.test.ts` covers both members, current and legacy closes,
more than 100 hidden reports, human posts, read acknowledgements, saved first-close
position, list status, socket delivery, restart/rebuild and independent parent/child close.
`test/conversations/access/permissions/chat-access-regression.test.ts` checks removal during HTTP loading and unrelated turn or file activity.
`test/people/members/member-guard-http.test.ts` keeps missing organisation setup at HTTP 503 and
checks that unexpected read failure details stay out of replies and logs.
Raw late rows remain in the event log and read table. There is no unread-count API
in this backend; hidden completed messages are absent from the displayed history.

PARTIAL: conversation-list paging beyond its existing 100-candidate limit remains
for the next part. Public close, cleanup and screens are not included.
Fresh-install qualification: NOT RUN.

## Close-safe turn acknowledgements (P4-6 PR 4, first part; Part of #88)

A stored `conversation.closed` on either `conversation-<id>` or legacy
`participation-<id>` refuses delayed starts with an ordinary `ack.refused`.
No token, expiry, model or context is returned. A never-admitted turn records one
failed `computer.turn_closed`. Already admitted work remains for PR 5 cleanup;
refusing a pass is not evidence that execution stopped. Exact replays and new
report sequences receive the same refusal. The shared connection stays open.

For a shared child whose admission was refused, `agent.turn_failed` may use the
saved failed `computer.turn_closed` instead of a start. The server reads that
close at the position held by the computer summary. It requires a server-written
close, no saved admission, and matching computer, assistant, conversation, turn,
requester, thread and shared-only class. Normal report sequence and digest checks
still apply. The failure records no new lifecycle event and returns no credentials.
Other output, completion and output-lost reports still require an admitted start.
The real computer channel tests cover both close streams, failure acknowledgement,
exact replay and another conversation continuing on the same connection.

`ChatFacts.turnEnded` tracks turn completion and budget stops separately from
`conversationClosed`. The turn-ended refusal remains `Turn is closed`.
Credential delivery reads incremental chat facts before context, after context
and after signing, with membership checked before release. These reads add no
conversation stream or close position to `authorityFence`.

The chat summary keeps its content append position separate from a later legacy
close. Late reports retain their digest, duplicate and sequence checks. The approval
watcher checks both conversation and participation positions before leaving a pending
approval unchanged. Closure cancels that approval through the existing reader.
History and read acknowledgements use the same close-position and message-author check.
After close, only human `message.posted` rows remain visible and can be marked read.

Public close and execution cleanup remain later work. Display reads are covered
below. Fresh-install qualification: NOT RUN.

Member directory GETs return `permissions.invite: true` after current Owner/Admin
checks. The look-up reads the account's projected identities with their checkpoint,
then checks outstanding member events and the matched member histories. Two active
memberships, no active membership or more than 10,000 outstanding events return 403.
A recent invitation join or first-owner claim can return HTTP 425 with
`{ status: 'access_applying' }` for up to 30 seconds. That reply requires a saved
admission beyond the member table's checkpoint or an unapplied receipt for that
admission. The check also returns 425 if the worker has saved the first owner's
ownership event during the read and OpenFGA has yet to apply it.
OpenFGA errors return 503. A successful read needs the saved role, current permission
and each required receipt. An ordinary member's directory read returns 403 even
during their join.
Detail GETs return `changeRole` and `remove: true` for active non-owner
targets, including the caller. Owner targets keep both false. Member headers keep
literal false flags. These reads append nothing.

`test/tools/approvals/decisions/approvals.test.ts` covers saved drift and a failed catalogue check followed by
renewal while an approval is unread. The existing approval reader saves cancellation;
a late Approve cannot send a call. An unchanged check alone preserves approval.
Gateway restart is covered; no watch worker is added by #48 PR 3's first part.

## Shared child output admission

Every new child output report must name the thread from its first server-owned
`computer.turn_started`. That saved start must have `sharingClass: shared_only`
and `executionMode: restricted`, and match the computer, assistant, conversation,
turn and message author. Missing, private, closed or substituted turns are refused
before saving prose and appending. The report class still belongs only on start reports.
The saved start supplies the class for later output.

Reports use the computer summary with a separate ten-second history deadline.
They add no conversation stream to an access check. Exact saved report retries
keep their digest check and can be acknowledged after the computer turn closes.
`test/conversations/shared/shared-child-reports.test.ts` covers these refusals and closure retries.

## Computer credential delivery

The bridge and lifecycle worker use `SandboxClient.credentials` from
`@opencrane/isolation-workloads-kubernetes`. [Server](src/computers/sandbox.ts)
and [Ops](../ops/src/worker/sandbox.ts) each start their own Kubernetes command.
Delivery uses root-only Pod exec and standard input, without token arguments.
Both callers include the issuer's public P-256 JWK as `verifier`. The computer
checks the signature and saves the key, signed identity and local Pod UID beside
the token hash and expiry. The server then presents the
actual token to `/bridge`. Public HTTP replacement is removed. Deploy the new
computer image first; old images refuse delivery because the installer is absent.
See the [computer contract](../computer/README.robot.md#bridge-credential-delivery).

## Conversation preferences (P4-6 PR 3; Part of #88)

`POST /api/conversations/:conversationId/state` checks the request with
[`chatStateCommandSchema`](../../libs/protocol/conversations/list/README.robot.md#archive-and-read-commands).
It accepts `{id, action: archive, archived, expectedArchivePosition, joinEventId}` or
`{id, action: read, throughPosition, throughEventId, joinEventId}`. Only the caller's
currently readable conversations qualify, including closed chats. Writes require
the member guard and configured Origin. They need no spending permission.
Each command appends once to `chat-state-<memberId>`. Archive commands reject a
stale opposite choice. Read commands verify the submitted event against the saved
log and available history; the existing projection keeps the maximum across devices.
Commands load incremental summaries before the two-second access check. Only member,
participation and relevant assistant/team streams enter that check. A changed member
preference stream allows at most three append attempts, each with fresh access checks.

Retries verify the stored identity, data and original input hash, including archive
expectations. Event ids are hashes of silo/member/command ids; `correlation.request`
holds the input hash. Neither contains content. Changed same-id inputs return 409.
`GET /api/conversations/:conversationId/changes/:commandId` checks the caller's
preference stream before the shared feed, point-reads the saved event and returns
`projection.content: applying|current` separately. Missing results remain unknown.
Old joins and other people's choices are unavailable. List rows include `joinEventId`,
`archived`, `archivePosition`, `throughPosition` and optional `throughEventId`.
Invalid bodies return 400, denied access 403, conflicts 409 and unavailable writes 503.
All replies use no-store. Reads, archive and read markers start no turns or computer
activity and reserve no money. Screens and fresh-install qualification: NOT RUN.

`test/conversations/direct/closing.test.ts` covers lost replies, changed and concurrent retries,
stale opposite choices, unrelated stream changes, read verification and maximum,
rebuild, re-addition, two server instances and closed personal sessions.

## Welcome survey HTTP (P4-18 row 4; Part of #101)

`GET /api/onboarding` reads exact personal-stream history through an incremental
summary. It returns `state: not_started|survey|review`, survey generation,
position, nextStep (null after step 4), authorised decrypted steps and up to 20
recent receipts. It does not depend on a lagging read table. Each saved answer
is checked with the event catalogue's ciphertext digest before decryption.

`POST /api/onboarding/survey` accepts strict `commandId`, `generation`,
`expectedPosition` and `operation: save_step|restart`. Save also takes typed
`answers` including `step: 1|2|3|4`. Only a confirmed preceding step allows
advancement. Editing drops later current answers. Restart appends the next
survey generation; it never rewrites earlier events. Step 2 groups require
current membership in each selected group. Content loads before the two-second
write check, which watches member and selected group streams only. Each command
makes one conditional append. Replies are checked against the saved event,
including when NATS returns another device's same-id acknowledgement.

`GET /api/personal/changes/:commandId` point-reads the original saved survey event.
Missing commands remain unknown. GET never repeats a write. Replies use no-store
and the shared member guard; writes require the configured Origin. Invalid fields
return 422, stale or changed input 409, access refusal 401/403/425 and service
failure 503. An uncertain append returns 503 with `status: unknown`.
The server needs `PERSONAL_KEY_DIRECTORY`, pointing to the private directory used
by the membership key reaction. It has no default and does not use conversation
keys. These routes work without chat or computer configuration. Keys use existing
`personal:<memberId>` custody; routes never prepare keys.
No model call, computer wake or spending path is used.

`test/survey/survey-http.test.ts` covers real NATS/PostgreSQL/OpenFGA requests, reload,
replay, edited progress, strict fields, lost replies, same-id races, two-device
restart, slow history, unrelated activity, missing keys and removal during reads.
The survey reply readers validate the Onboarding, Persona, Survey and Welcome contracts
used by Web. They retain extra fields when comparing retries and checking for private text.
Run it with the supplied `PG_TEST_URL`, `nice -n 10` and one Vitest worker.
Persona approval selects the exact current revision with its number, id,
generation and expected personal position. It uses the same conditional append
and original-command status route. The survey append retains all earlier
personal events. Fresh-install qualification has not run for these routes.

### Persona revisions

`POST /api/onboarding/persona` takes `operation: revise`, `mode: generate|replace`,
the survey generation, expected personal position and a scoped command id. Replace
also takes the full `replacement`; it must have 1–4,096 UTF-8 bytes. Generate uses
the saved four steps and renderer `persona-v1`. It stores a new encrypted revision
on the same personal stream with one conditional append. The server never calls a
model, prepares a key, wakes a computer or changes assistant settings.

`GET /api/onboarding/persona/revisions` returns metadata newest first, 20 by
default and at most 50. `limit` and `before` page by revision number. Detail
`GET /api/onboarding/persona/revisions/:revisionId` accepts the returned event id
or revision number and opens only one own version. It loads that version's encrypted
record before checking current membership, then decrypts only when access still holds.
The shared member guard runs before every read. Approval is a separate `approve`
operation on the same POST route. It never decrypts persona text. Progress, revision
list and detail show the approved revision and its saved time separately from the
current candidate. A later edit or restart retains the approval. Content history loads before the
short write authority check; the personal stream is the content CAS, not an
authority stream. Changed retries return 409. The original receipt comes from
`GET /api/personal/changes/:commandId` and includes the revision number/id.
Earlier versions remain after edits or survey restart. A restart clears the
current candidate, not history. Turn use is separate later work.

## Shared member guard

The welcome routes read `welcomeScripts` from `@opencrane/agents-personal-onboarding-welcome/script`.
They use the same member guard and save a frozen `welcome-v1`
start only after checking the assistant assignment and, when assigned, the exact
approved persona. The next answer uses one conditional personal-stream append.
The last answer remains `completion_pending`; these routes start no turn, wake
no computer and spend nothing. The sign-in progress read checks membership without
opening any answer. The first survey save can create a key for an existing member.
See [onboarding route contracts](src/onboarding/README.robot.md).

`src/members/guard.ts` supplies `requireMember` and `sameOrigin`.
Account, chat, approval, file and personal tool routes import
`MemberRefusal` directly from `@opencrane/people/member-refusal`. Other member routes, screenshots,
live view and integrations keep their existing checks pending migration in #121.

The HTTP guard supplies the session and the result of the Origin check to
[Conversations](../../libs/conversations/participation/src/member-session.ts).
`requireMemberSession` returns the verified session, member id, configured
options and chat access result. It checks the issuer-bound cookie, configured organisation and silo,
exact identity exceptions, Origin for writes, current event-log membership,
OpenFGA membership and conversation access. Refusals carry HTTP 401, 403, 425 or
503 and their response status. Missing organisation setup returns 503. Each guarded
reply uses `Cache-Control: no-store`, including refusals. File parser refusals do too.
The identity exceptions already worked in these routes before this change.

The guard calls the existing read access check. It never opens a write check or
reads a whole conversation history. Commands still load their history before
starting the two-second write check. File and approval ids keep their existing
word-character restrictions; chat ids keep the wider event-catalogue format.

`test/people/members/member-guard-http.test.ts` checks all 16 migrated HTTP operations for missing
organisation setup, an unlisted identity and a cookie from another issuer. It also
checks a silo/binding mismatch with otherwise-valid membership and separate Origin
refusals for POST messages and participants. Each write succeeds from the website
with the same cookie and body. Removing the silo comparison or write Origin check
makes these cases fail with HTTP 200 instead of 403. The
organisation audit follows `requireMember` through `requireMemberSession` and
`memberCandidate` to `isOrganisationSession`. Removing any call fails the audit. The
first test commit fails 22 cases before the guard is added: 16 setup statuses and
six missing cache headers. Existing route tests cover allowed requests, removals,
conversation access, Origin and slow histories. The required changed-route checks
run with `PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres` under
`nice -n 10`. Full root tests and a fresh-install journey are NOT RUN for this part.

## Personal tool-instance HTTP routes

Import `McpInstanceOptions` from [instance.types.ts](src/integrations/instances/instance.types.ts).
Use the membership checks from chat without passing the chat keys.
[Instance routes](src/integrations/instances/instance-routes.ts) register the HTTP handlers.

`GET /api/my/tools/:serverId/profiles/:profileId/instance?instanceId=…` returns
the current owner's safe status. Its `/stop` and `/wake` POST routes take only
`changeRef` and `expectedSequence`. The server derives the run; extra identity,
generation or action fields are invalid. Wake always refuses with
`profile_or_admission_unavailable`. Stop records intent only; no worker runs it yet.
`GET /api/my/tools/changes/:changeRef?instanceId=…&profileId=…&serverId=…` reads
the owner's original receipt, including after a later run starts.
The exact instance reference identifies saved history. It grants no access.
These query fields are needed until usable personal profile lookup is available.

`requireMember` checks the session, organisation, silo and mapped member.
Its `sameOrigin` check protects writes. [Request limits](src/integrations/instances/instance-input.ts)
use `mcpInstanceStartSchema.shape.instanceId` from `@opencrane/events-tools-instances`.
The routes and worker reports accept the same 64 lowercase hexadecimal digits.
Tools loads instance history before its final membership check or short write check.
No conversation stream is read or watched.
Replies use `Cache-Control: no-store`, including malformed or oversized POST bodies.
Missing or foreign instances return 404 with `status: unknown`; a missing change
on an owned instance returns 200 with `status: unknown`. Neither is terminal proof.
Invalid input returns 400, changed retries and stale revisions return 409,
and unavailable dependencies return 503 without internal response details.

`POST /api/org/integrations/:serverId/instances/:instanceId/stop` takes only
`profileId`, `changeRef` and `expectedSequence`. The server supplies the silo,
actor and current run. `GET` on the same path with `/changes/:changeRef?profileId=…`
returns only that admin's original stops. It never changes an instance.
Owners and admins can use these routes for another member's instance. A plain member
is refused before that instance's history is read. Writes check the admin role again
after history and before the conditional append. Membership and ownership histories
load with a ten-second limit before the two-second write check starts. That check
watches the actor's member stream; a caller using the Owner role also watches the
silo's ownership stream. Another person's ownership change cannot refuse an Admin's
stop, while an acting admin's demotion still refuses it. Responses contain only status,
change reference, sequence, run generation and reason. Both routes use the same
4,096-byte POST limit, strict ids, `no-store` and safe error replies as member routes.

There is no workload start, wake, credential release, callable instance or new installer.
Every MCP still installs through the shared hosted path.

### Authenticated worker observations

`registerMcpInstanceWorkerRoutes(app, store, silo)` returns a trusted in-process
`register` function. It checks an exact saved identity, start, run, workload digest,
known Pod UID and expected sequence. It issues a random bearer for at most 30 seconds.
The trusted caller receives the bearer once; the server retains only its SHA-256 digest
as the lease lookup key and hashes incoming credentials before lookup. A timer removes
each expired lease. Replacing a registration retires the earlier pass for that instance,
cancels pending append backoff and prevents further publish attempts. Append also uses
the pass's remaining lifetime as its deadline. Closing the server cancels all timers
and passes. There is no HTTP registration route.

`POST /internal/mcp/instances/:instanceId/observations` takes `changeRef`,
`expectedSequence`, `state` and optional safe `reason`. It requires that worker pass;
member and admin cookies grant no observation permission. Each new report checks
saved history again and makes one conditional append. Changed retries conflict.
The pass supplies all instance, user, profile, server, run and Pod fields.
Replies and parser errors use no-store and hide internal errors.
The [worker type](src/integrations/instances/instance.types.ts) comes from the registration
check in Tools. A failed check must raise a recognised error before Server
can give a specific refusal. Both constructed and thrown validation errors
give a 400. Other failures give a 503 with no details.

The normal server registers the route when instance dependencies are configured.
No process registers a live workload worker yet. Pod creation and confirmation against
Kubernetes remain design row 3. Reports cannot wake, release material or claim callable
readiness.

### Worker credential correction checks, 12 October 2026

Runtime changes: `ff0c8e45` and `9d4575a9`. Rebased onto
`2f56a09fb11c8128e366d17c9ab0f13393411ad2`; the rebase completed and that base
is an ancestor of this branch. Test commit `417d2241` preceded implementation.
Its five new cases failed: expiry and replacement each allowed another publish,
and the lease map retained the bearer and expired entry. The NATS failure injection
now lives in the event-store test helpers, without adding dependencies.

PASS: two final focused runs, 15 files and 566 tests each, in 226.06 s and 192.81 s.
Both ran under `nice -n 10`, with one worker and
`PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres`.
The batch covers all event-store tests, worker and member instance routes, model
instance commands, instance event contracts, event security rules and both unchanged
authority test files. Tests use disposable NATS/OpenFGA and private test databases.
The new retry cases assert no further publish, no later event and unchanged instance
state. The storage case checks retained lease entries and automatic expiry cleanup.

PASS: full lint, workspace typecheck, event catalogue (129 types), standalone Knip,
dependency rules and changelog checks. Lint reports 16 existing warnings and no errors.
Logs: `/tmp/p3-10-pr2c-fix-final-{2,3}.log`,
`/tmp/p3-10-pr2c-fix-{typecheck,events,knip,changelog}-final.log` and
`/tmp/p3-10-pr2c-fix-deps.log` and `/tmp/p3-10-pr2c-fix-lint-complete.log`.
NOT RUN: full root suite, live Kubernetes and fresh-install qualification.
Admin commands and live workload registration remain unfinished.

### Worker observation source checks, 12 October 2026

Source `144ddd5c`; base `326eaeae`. Linux worktree, disposable NATS/OpenFGA and
private PostgreSQL test databases; not a fresh silo. The pinned gateway was fetched
before the final runs. PASS: `npm ci` and the requested NATS/Lychee links.
Tests-first commits: `20454674`, `20d4aff1`, `2bfed203`. Failing checks covered missing
worker behaviour, stale observation revisions, member cookies and retired workers.
PASS: two seven-file batches, 467 tests each, in 84.17 s and 72.08 s. Both used
`nice -n 10`, one worker and `PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres`.
Both authority test files are unchanged. PASS: lint, workspace typecheck, check:events
(127 types), standalone Knip and lint:changelog. Lint has 15 existing warnings.
Logs: `/tmp/p3-10-pr2c-tests-final-{1,2}.log` and
`/tmp/p3-10-pr2c-{lint,typecheck,events,knip,changelog}.log`.
PARTIAL: design row 2; admin commands and their refusal cases remain next.
NOT RUN: full root suite, live Kubernetes and fresh-install qualification.

### Source checks, 12 October 2026

Runtime source: `ab3fade6`, based on main `f46d7721`. Linux worktree after `npm ci`;
NATS and Lychee use the requested local tool links. HTTP uses Fastify request injection
with real disposable NATS, OpenFGA and PostgreSQL databases. This was not a fresh silo.
Test-first commits: `a1fce8bf` failed all ten initial HTTP cases; `40b777bf` failed
three cases requiring server-derived runs; `4114ac8d` records the parser-cache refusal
after that case failed. The fixes keep every refusal and original-receipt assertion.
PASS: two focused batches, 497 tests each in 27.14 s and 29.63 s, one worker,
`nice -n 10` and `PG_TEST_URL`. Earlier checks used the supplied port 55432;
final batches used a throwaway PostgreSQL container, removed with its volume afterwards.
PASS: workspace typecheck, event catalogue (125 types), standalone Knip and changelog checks.
PASS: full lint. Logs: `/tmp/p3-10-pr2b-lint.log`.
Both authority test files are unchanged. No full root suite ran.
PARTIAL: design row 2. Observation/admin commands and worker registration remain unbuilt.
NOT RUN: their refusal tests, live Kubernetes and fresh-install qualification.
Logs: `/tmp/p3-10-pr2b-tests-final-{1,2}.log`, `/tmp/p3-10-pr2b-typecheck-final.log`,
`/tmp/p3-10-pr2b-events.log`, `/tmp/p3-10-pr2b-knip.log`, `/tmp/p3-10-pr2b-changelog.log`.

## Dated MCP catalogue evidence

Tool lists carry check and expiry dates; undated lists cannot authorise calls.
Unchanged checks preserve the approval rule revision while advancing the write position.
The [projection contract](../../libs/projections/main/README.robot.md#dated-mcp-catalogue-evidence)
records snapshot and expiry rules for #48 PR 1.

Discovery uses the shared catalogue hash format from `@opencrane/events-tools-revisions`.
Append and policy replay check those hashes against the saved definitions. Catalogue
checks renew only the exact server and silo; incomplete older lists stay unavailable.

The private-turn preview tests use dated recall definitions and their calculated hashes.
They still check empty previews, permitted facts, omissions, access changes and the
16 KiB and 32-reference limits. An undated legacy catalogue cannot authorise preview reads.

The memory fairness cases start fresh service fixtures. They do not reuse history or
unfinished recovery records from earlier tests. Their 13-request completion check,
1,500 ms deadlines, private refusal and database connection limits are unchanged.

The nightly binding cases run before fairness cases replace the shared service fixtures.
This keeps their event store alive for consent, retry and replay checks. Their assertions
and time limits are unchanged.

The MCP recovery cases also start fresh service fixtures. This keeps earlier grant
and catalogue histories out of each timed write. Each case must receive HTTP 200
and reach the simulated append failure once before checking its recovery records.
The following cases also use fresh services because NATS stops when a test finishes.
Memory passes still last at most two seconds.

## Memory scope and search reads

[Memory history](../../libs/memory/history/README.robot.md) owns exact search,
page references and checks on each source. Server checks access to the scope
before asking for any private text.

Memory GET routes return HTTP 503 with
`{status: "unavailable", reason: "permissions_applying"}` and `Retry-After: 1`
when the existing access check throws `AuthorityApplying`. No exception text or
private identifiers leave the server. Other failures keep `memory_unavailable`;
refusals keep their existing status. Each retry checks current access again.
`memory-main.test.ts` leaves the ownership seed unapplied, checks this reply for
scopes, facts, maintenance and detail, then applies the seed through the ordinary
permission handler and requires successful personal scopes and facts reads.

Scope discovery checks explicit note grants before the assistant's OpenFGA receipt
and `actsFor` permission. With no applicable grant it omits the notes. This prevents
a newly created assistant whose permission work is pending from blocking the
requester's personal scope. Granted notes still require all existing checks;
missing receipts remain HTTP 503. No access result is reused between requests.

`test/memory/startup/memory-main.test.ts` starts `src/main.ts`, the dev-stack server entrypoint,
with an empty event store and fresh PostgreSQL databases. It uses real NATS,
OpenFGA and the live memory projection worker. It then supplies account events
and a test session, leaving a new assistant's permission receipt unapplied.
The first scopes request includes that assistant, as the workspace does.
It must load personal memory, save and search a fact, and retain it after server
restart. A second case grants note access and requires HTTP 503 until the
assistant permission handler finishes. Key directories stay private (0700).
These are service integration tests; they do not qualify governed MCP recall.
The [first-load receipt](../../docs/process/memory-fresh-503/receipt.md) records
the failing-first result, fresh browser checks and the remaining projection-lag UI limitation.

`GET /api/memory/scopes?assistantId=...&groupId=...` returns the requester's own
scope and permitted selected scopes, their audiences, separate operation rights and limits.
`GET /api/memory/:scopeId/facts?q=...&cursor=...` returns current, unexpired facts.
Session identity uses the existing member binding. Roles and labels grant no memory access.
Notes require their current assistant audience, `actsFor`, and an explicit `memory_read`
grant checked as OpenFGA `resource#use`. Missing grants deny. Only unapplied grants for the caller, their groups or the selected
assistant return 503. Grant kinds stay separate even when their ids match. Applied checks
and group checks are reused within one request and are checked again on the next request.
Reads check permission once, without a write fence or conversation history.

Queries allow 256 UTF-8 bytes after NFC normalisation and eight Unicode words.
The index and query use the same lower-case Unicode letters, combining marks and numbers.
For example, `INV-12` supplies the words `inv` and `12`. Each word must match as a prefix.
Facts with every query term present in full come first. A hyphenated term matches in full
when it is the entire hyphenated identifier in the fact. Both `INV-12-001` and
`INV-120 covers 12 boxes` are prefix matches for `INV-12`. Searching for `inv 12`
with a space accepts the two whole words anywhere in the fact. Within each group PostgreSQL
orders by pin, text rank and memory id. Blank browsing orders by pin and memory id.

The query checks the silo, scope, available status, projection generation and expiry before
paging. PostgreSQL keeps one extra matching id to check whether another page exists.
Only the selected ids supply text. Pages contain up to 20 whole facts and 16 KiB,
with no totals or sources. Recall shares this query and reserves space for its proof
and reply. A fact that cannot fit alone with its cursor is replaced by
`{memoryId, revision, reason: "page_limit"}`.

Signed cursors use the existing cookie secret with a separate signing prefix. They bind
requester, silo, scope, normalised query, order, scope position and projection generation.
Cursors from the previous ordering return 409. Expiry uses the first page time at
millisecond precision, so later pages keep the same offsets.
Changes reset paging with 409. Memory or setup-table lag and a concurrent rebuild return 503.
Scope lookup uses the same setup-table path with or without stored facts and skips old id formats.
Unknown, foreign and forbidden scopes return the same 404. Invalid input returns 422.
All responses use `Cache-Control: no-store`. Startup uses the existing database,
NATS and OpenFGA settings. Set `MEMORY_KEY_DIRECTORY` on the server and memory worker.
Without it, the server returns `{status: "unavailable", reason: "memory_unavailable"}`
with HTTP 503. The worker needs the existing directory; it never creates missing custody.
The [worker instructions](../ops/README.robot.md#run-the-live-memory-worker) cover setup.

`test/memory/facts/` runs HTTP reads with real NATS, PostgreSQL and OpenFGA.
Set `PG_TEST_URL` to a PostgreSQL service that permits disposable databases.
`GET /api/memory/:scopeId/facts/:memoryId` returns one authorised, unexpired fact
and separately checked source statuses within 16 KiB. Unknown, foreign and forbidden
fact ids use the same 404. Expired facts also return 404. Destroyed and quarantined facts
return HTTP 200 with `{status: "unavailable", scopeId, memoryId, revision, reason}`.
The reason is `destroyed` or `quarantined`; this result contains no fact text or sources.
Older quarantined rows can have `revision: null`. Detail reads only their identity,
expiry and content status, so missing text metadata cannot turn this into a service error.
Projection lag or a changed generation still returns 503.

Source checks use existing conversation permissions before looking up content. An indexed
lookup finds one message id within the caller's latest participation period after the
conversation worker has caught up, then confirms one
event at that position in NATS. No source check replays a whole conversation.
A denied or missing source returns only `{status: "refused"}`. A service failure returns
only `{status: "unavailable"}` while the readable fact remains available. Neither result
contains a reference or preview. Member statements return the neutral label "a member's
statement", without memberId or commandId, including after the author has left.
Source checks need the server's existing chat settings and conversation read table.
No source preview is stored or returned.
Oversized authorised detail returns 503. The fresh empty runner and HTTP read test
passes with real services.
Full fresh-install memory journeys and native turns remain NOT RUN.

[Memory changes](../../libs/memory/changes/README.robot.md) limits concurrent
writes and checks their sources. Use its command reference and journal to
recover the original result after an interrupted append.

`POST /api/memory/:scopeId/facts` accepts commandId, text, kind, pinned, expiresAt,
sources and dependsOn. It accepts human writers only and checks Origin. Person ownership
and group membership grant write access. Notes require `memory_write` from saved grants
and OpenFGA; a read grant never supplies it. Empty sources record the writer's statement.
Chat sources are allowed only in person scopes, with message access checked separately.
Current chats cannot prove durable whole-group visibility, so shared message sources are refused.
Preferences stay personal. Text allows tabs/newlines but refuses other C0 controls.
Commands and events have separate 16 KiB limits. Dependencies require a live same-scope revision.

Write permission is checked before inspecting scope history, dependencies or sources.
Chat access is checked before an indexed message lookup in the conversation read table.
The lookup checks that the worker has caught up, then checks one saved event in NATS.
These content checks finish before the final two-second access check. The final check
watches only member, assistant, team and write-grant streams. Member and scope permission
history, and OpenFGA checks, finish before taking a database connection or command lock.
The watched stream positions are checked before taking the lock and again before append.
Each command makes one conditional append at the scope position read from history.

Each process allows four active memory writes. Each member can have at most one
active write and one queued write across all their scopes and sign-in sessions.
The member identity includes the silo, so members in different silos stay separate.
A second queued write from the same member is refused immediately. Permission history
and OpenFGA checks finish before asking for a slot or reserving a database client.
Up to eight writes can wait for at most 100 ms. A released slot goes to the oldest
waiting write whose member is free to write. Requests for a member and scope already
active or waiting are also refused immediately.
A full queue or expired wait returns 503 `{status: "unavailable", reason: "memory_busy"}`
with `Retry-After: 1`. Waiting writes hold no database client. The permission stream
positions are checked again after waiting and before taking the command lock.
A slow append holds one shared connection for that member, leaving the default
10-connection pool room for other queries. Separate server processes each have their
own limit and pool.
A PostgreSQL advisory lock keeps attempts for the same command together across servers.
Remember and Correct wait at most 100 ms for a database lock. Forget allows up to
1,000 ms for each command and fact lock, capped by the time left in the original
two-second access check. This covers connection setup and PostgreSQL replies as well
as contention. A busy lock still returns 503. Access is checked again after taking
the locks and before append. Work inside the lock holds one database client. It reads only scope events newer than the earlier history,
with a 100 ms deadline. Refusal checks use the same read limit and the remaining write
deadline. No conversation content or OpenFGA checks run inside the lock.

The full encrypted event size is checked before a revision key is created. Changed saved
inputs return 409. Lost replies return `outcome: "unknown"`; clients check
`GET /api/memory/:scopeId/changes/:commandId` instead of resending. Status returns only
this principal's original command, after projection catch-up, including for a notes writer
without a read grant. Receipts contain references and audience, never text. An unusable
consumed command keeps its accepted receipt and adds `contentStatus`: erased, superseded or invalid. It never
compares old text, provisions a replacement key or appends again. Missing custody returns 503.

The existing 0700 key directory also holds temporary command records. Their fingerprint
leaves text out. A resolved record is deleted. Each new record stores the expected scope
position used by its conditional append. A timeout alone cannot prove failure: NATS can
still accept a delayed publish. After the append window ends, status, retry and recovery
checks release an unknown key only when the scope has advanced beyond that expected
position without saving the command. That proves the delayed append cannot succeed.
An unchanged scope stays unknown and keeps its key. Older unknown records without the
expected position also keep their keys, even if the scope advances. Prepared records
can be removed because no append was issued. Failed commands keep only the destroyed-key
marker and cannot append again. An unseen command stays unknown.
Startup launches recovery in the background. Calls for the same key directory within
one process share an active scan and wait for it to finish. This keeps overlapping scans
from timing out on each other's command locks and returning before cleanup. The scan is
released after success or failure so later calls can check again. Separate processes
still use the existing database locks. Recovery reads directory entries gradually,
yields after every 16 records and limits each scope read to one second. It reads history
before taking a database connection, then checks that the record has not changed under
the command lock. A damaged record, busy lock or event-store outage leaves the record
for a later check and never stops startup.
Keep all servers for a silo on the same database and key directory.
The correction restart test holds a real recovery lock beyond the competing scan's
100 ms acquisition limit. Both pending records must disappear, the saved correction
must remain readable and the append count must stay at one. The original saved,
delayed and forgotten cases retain their assertions.
Fresh-install memory journeys and native turns remain NOT RUN.

### Forget database delays

Part of #576. The load check used this worktree's own `npm ci` installation,
NATS binary and disposable PostgreSQL container. All test commands used `nice -n 10`
and `PG_TEST_URL` pointed to that container. No root suite or live journey ran.

The group cleanup completion case at base `b95a15cce` returned 503 before its worker
started.
Temporary diagnostics recorded `Database lock acquisition cancelled or expired`
from `acquireProjectionLock` in `libs/projections/database/src/pg.ts`. The 100 ms limit covers
pool connection setup and PostgreSQL replies, even for an uncontended lock. The
fixture had already waited for service health and applied its access records.
The correction-versus-Forget case passed in this diagnostic run; its older failure
was not reproduced separately.

The regression tests hold real command and fact locks for 150 ms after Forget tries
to acquire them. Both returned 503 before the fix. The test commit `cf5d92efe` precedes the
product change. The fixed requests return 200 and append exactly once. A separate
case spends 2,100 ms in the lock work and checks for 503, no append and an intact key.
The original permission, memory and status assertions remain in place.

Diagnostic checks before the repeated verification:

- FAIL: the original group-completion case returned 503 under concurrent test load.
  The same partial baseline later hit a separate nightly binding-status timeout.
  It was stopped after diagnosis and is excluded from the 20 verification runs.
- PASS: a focused trace of the original group-completion and correction-versus-Forget
  cases passed both tests before the fix; this confirms the failure was intermittent.
- FAIL as expected: both new short-lock tests returned 503 before the fix.
- FAIL: the first focused run after the fix passed both short-lock tests but the
  expiry test passed extra fixture fields to the strict key-status validator.
  The test now supplies only the memory identity fields.
- PASS: the next focused run passed all three lock tests.
- NOT RUN: the first MCP load companion could not complete its gateway setup because
  the gateway binary was absent. One setup also timed out contacting OpenFGA.
  The verification below uses two concurrent HTTP memory suites instead.

Checks completed before the repeated verification finished:

- PASS: `nice -n 10 npm run lint`.
- PASS: `nice -n 10 npm run typecheck`.
- PASS: `nice -n 10 npm run check:events` (157 event types).
- PASS: `nice -n 10 npm run lint:unused` (knip).
- PASS: `nice -n 10 npm run lint:changelog`.
- PASS: `libs/events/main/test/security-rules.test.ts`, 460/460 tests, one worker.

The repeated runs use the complete `apps/server/test/memory.test.ts` file, two
separate Vitest processes at a time, with one worker each. Each process has its own
service fixtures and database. Logs and the per-run exit codes are kept in
`/tmp/ci-flakes-22/` on the build machine. This is test-fixture evidence only;
fresh-install and live memory qualification remain NOT RUN.

The full-file verification result is FAIL: 18 runs passed all 245 tests. Runs 11
and 12 each passed 244 tests and exceeded the 30-second limit in
`rebuilds binding status without any key, model, tool, computer or scheduler port`.
That same test timed out in the pre-fix baseline. It rebuilds the memory projection
twice and does not call Forget. These failures remain FAIL; neither run was retried.

Both reported Forget cases and all three new lock regression tests passed in every
run. The lock change is verified, but the full-file load check is not green.

Each process ran this command with `PG_TEST_URL` set to the disposable database:

```sh
nice -n 10 node node_modules/vitest/vitest.mjs run \
  apps/server/test/memory.test.ts --maxWorkers=1 --reporter=verbose
```

| Run | Result | Tests passed | Duration |
| --- | --- | --- | --- |
| 01 | PASS | 245/245 | 563.19 s |
| 02 | PASS | 245/245 | 558.22 s |
| 03 | PASS | 245/245 | 414.31 s |
| 04 | PASS | 245/245 | 411.41 s |
| 05 | PASS | 245/245 | 374.20 s |
| 06 | PASS | 245/245 | 374.40 s |
| 07 | PASS | 245/245 | 369.18 s |
| 08 | PASS | 245/245 | 370.76 s |
| 09 | PASS | 245/245 | 412.53 s |
| 10 | PASS | 245/245 | 411.98 s |
| 11 | FAIL | 244/245 | 572.25 s |
| 12 | FAIL | 244/245 | 578.43 s |
| 13 | PASS | 245/245 | 496.20 s |
| 14 | PASS | 245/245 | 496.77 s |
| 15 | PASS | 245/245 | 387.99 s |
| 16 | PASS | 245/245 | 387.32 s |
| 17 | PASS | 245/245 | 379.10 s |
| 18 | PASS | 245/245 | 381.22 s |
| 19 | PASS | 245/245 | 389.25 s |
| 20 | PASS | 245/245 | 389.69 s |

The Node service exposes sign-in routes, invitation acceptance, the organisation MCP
register, a health check and authenticated WebSocket routes. It does not serve static
files: `GET /` returns 404. The [web app](../web/README.md) is built and served separately;
during development Angular's server runs on port 4200 and
proxies `/api`, `/auth` and `/ws` here on port 8080. The membership command writes only to
the event store; projection writes belong to listeners in `libs/projections`.

## Entrypoint and operation

[main.ts](src/main.ts) starts Fastify and attaches `/ws`. From the repository root:

```sh
npm start -w apps/server
curl --fail http://localhost:8080/healthz
```

Provision OIDC settings first; startup rejects missing or invalid configuration.
Required: `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_REDIRECT_URI` and
`OIDC_COOKIE_SECRET` (at least 32 bytes, injected from the secret store).
Production also requires `OIDC_EXPECTED_ORG_ID` and refuses `OIDC_EXTRA_IDENTITIES`
whenever it is set, including empty values. Development and tests may use the latter
to name exact issuer/subject exceptions; it is empty by default.
The callback is `/auth/callback`.
See [auth configuration and defaults](../../libs/auth/main/src/config.ts), including
client-secret indirection, scopes, cookie settings and provider claim names.
`HOST` defaults to `0.0.0.0`, `PORT` to `8080`, `LOG_LEVEL` to `info`.
[WebSocket setup](src/realtime/websocket.ts) checks the origin and session on each upgrade.
[Member updates](src/realtime/realtime.ts) recheck directory access during delivery.
`WS_HEARTBEAT_INTERVAL_MS` sets the `/ws` heartbeat interval. It defaults to
15,000 ms and must be an integer from 1 to 2,147,483,647. Embedded servers
can supply [SocketTiming](src/realtime/realtime.types.ts) as the optional
fifth argument of `attachWebSocketServer`. Set `heartbeatIntervalMs` to
change the interval. The `sessionNow` clock supplies a fresh time during
the upgrade and again before the server connects any subscriptions.

[Upgrade tests](test/identity/websocket-auth.test.ts) check both timer
limits and require the exact configured origin even with a valid cookie.
The [heartbeat test](test/conversations/realtime/realtime.test.ts) uses
500 ms with real sockets and timers. Unanswered pings close at the next
tick. Answered pings keep the connection open. Other realtime tests keep
the production default, including the paused-consumer test.

`OTEL_EXPORTER_OTLP_ENDPOINT` enables optional trace export when set.
Disabling secure cookies or allowing insecure OIDC HTTP is only for local testing.

## File refusal reasons

The [Files worker](src/files/inspection/types-worker.ts) chooses a fixed reason
when inspection refuses a file. Its launcher checks the code after the worker copies the error. The upload response adds
`reason`; the request log records only that code alongside ordinary request facts.
Parser errors and document details never enter those lines. Refused inspection
still returns HTTP 415; an unsafe upload name still returns HTTP 400. Request size
and rate limits keep their existing responses. No event changes.

`test/files/requests/file-reasons.test.ts` checks all ten codes with synthetic files.
`test/files/delivery/file-upload-failures.test.ts` checks HTTP status, response and safe logs.
The [upload API](../../docs/architecture/upload-api.md) owns the code list.

## Ordinary Office parts

Office ZIP inspection accepts `.xlsx` directly under `ppt/embeddings/`,
`word/embeddings/` or `xl/embeddings/`. Each workbook passes the same XLSX checks.
A Word package renamed to XLSX is refused even if it contains a workbook part.
A workbook inside an embedded workbook is refused. The parent ZIP, embedded ZIP
bytes and their unpacked parts share the existing 2,000-part and 80 MiB limits.
The existing 8 MiB XML limit and worker time and memory limits still apply.

Only `printerSettings/printerSettings*.bin` parts are allowed as binary settings.
Other `.bin` files, macros, VBA, ActiveX, OLE objects and other embedded files remain
refused. Decoded external relationships must use an Office hyperlink type and an
HTTP, HTTPS or mailto target. External images, templates, connections, frames and
packages remain refused. Encryption, XML entity declarations, path traversal and
legacy Office checks remain in force.
Relationship elements can use the default package namespace or a declared prefix.
The worker resolves each element's namespace before checking its attributes.

`test/files/requests/office-upload.test.ts` builds synthetic ZIP documents in memory and checks
acceptance and refusal through `inspectFile`. Upload storage, extraction, events,
responses and logging retain their existing contracts. No dependency was added.
Fresh-install live qualification is NOT RUN.

## File upload runtime licences

The upload and recovery helpers select linux/amd64 image manifests for MinIO,
ClamAV and the bridge test Node base. The
[CI download notes](../../scripts/ci/README.robot.md#test-image-downloads) record
the original index digests, their selected manifests and the mirror failure.

These packages support file inspection and upload handling in `libs/files` and `apps/server`.
Their pinned versions and package metadata are recorded in the root lockfile.

| Component | Licence | Source or use |
| --- | --- | --- |
| ClamAV 1.5.2 | GPL-2.0 (OSI-approved) | [ClamAV COPYING](https://github.com/Cisco-Talos/clamav/blob/clamav-1.5.2/COPYING); virus scanner service |
| Copied OpenCrane 1 scanner | AGPL-3.0-or-later (OSI-approved) | `infra/clamav/upstream/LICENCE`; unmodified scanner source |
| MinIO JS client 8.0.7 | Apache-2.0 | installed package `LICENSE`; object storage client |
| file-type 21.3.4 | MIT | installed package `license`; checks file content signatures |
| yauzl 3.4.0 | MIT | installed package `LICENSE`; bounded Office ZIP inspection |
| cfb 1.2.2 | Apache-2.0 | installed package `LICENSE`; legacy Office stream inspection |
| fast-xml-parser 5.11.2 | MIT | installed package `LICENSE`; decoded Office metadata inspection |

MinIO's pinned server is AGPL-3.0. Uploads add no licence exceptions, provider SDK,
runtime data package or new computer-image package. MarkItDown is already in the
reviewed computer image.

The ClamAV service image and copied scanner have their own reviewed notices in
[`infra/clamav/LICENCES.md`](../../infra/clamav/LICENCES.md).

## Settings

The server, models and one-time bootstrap command read these environment variables.
“When needed” means a feature or connection is enabled. A process refuses to start if
one of its required settings is missing.

| Variable | Process | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `PORT` | Server | No | `8080` | HTTP port. |
| `HOST` | Server | No | `0.0.0.0` | Address for the HTTP listener. |
| `PILOT_RESTORE_READ_ONLY` | Server | No | `false` | With `true`, refuse API writes and hold bridges, child recovery, live views and ownership seeding after verified pilot restore. |
| `SHUTDOWN_GRACE_MS` | Server | No | `10000` | Maximum time allowed for a clean shutdown. |
| `NODE_ENV` | Server | No | None | Selects production sign-in rules and the development model-decision URL. |
| `OIDC_ISSUER_URL` | Server | Yes | None | Sign-in provider address. |
| `OIDC_CLIENT_ID` | Server | Yes | None | Client name registered with the sign-in provider. |
| `OIDC_REDIRECT_URI` | Server | Yes | None | Sign-in return address. |
| `OIDC_COOKIE_SECRET` | Server | Yes | None | Secret of at least 32 bytes for browser cookies. |
| `OIDC_CLIENT_SECRET_ENV_VAR` | Server | No | None | Name of the environment variable holding the provider secret. |
| `OIDC_POST_LOGOUT_REDIRECT_URI` | Server | No | None | Address to open after provider sign-out. |
| `OIDC_EXPECTED_ORG_ID` | Server | Production, or with NATS | None | Organisation allowed to sign in to this silo. |
| `OIDC_EXTRA_IDENTITIES` | Server | Development and tests only | Empty list | JSON list of exact issuer and subject exceptions. Production refuses any set value. |
| `OIDC_SCOPES` | Server | No | `openid profile email` | Sign-in details requested from the provider. |
| `OIDC_COOKIE_NAME` | Server | No | `oc_session` | Base name for the browser session cookie. |
| `OIDC_FLOW_COOKIE_NAME` | Server | No | `oc_auth_flow` | Sign-in flow cookie name. |
| `OIDC_COOKIE_SECURE` | Server | No | `true` | Requires HTTPS for browser cookies. |
| `OIDC_SESSION_MAX_AGE_SECONDS` | Server | No | `43200` | Browser session lifetime. |
| `OIDC_ORG_CLAIM` | Server | No | `org_id` | Provider claim containing the organisation id. |
| `OIDC_ROLES_CLAIM` | Server | No | `roles` | Provider claim containing role names. |
| `OIDC_STEP_UP_MAX_AGE_SECONDS` | Server | No | `300` | Maximum age of a recent sign-in for sensitive actions. |
| `OIDC_ALLOW_INSECURE_REQUESTS` | Server | No | `false` | Allows plain HTTP to the provider for local use. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Server | No | Unset | Sends tracing data to this collector when set. |
| `NATS_URL` | Both | Models yes; server when events are enabled | None | NATS event-log address, without credentials. |
| `NATS_NKEY_SEED_FILE` | Both | Yes when using NATS | None | Path to the NATS client key file. |
| `NATS_CA_FILE` | Both | Yes when using NATS | None | Path to the NATS certificate authority file. |
| `NATS_CERT_FILE` | Both | Yes when using NATS | None | Path to the client's NATS certificate. |
| `NATS_KEY_FILE` | Both | Yes when using NATS | None | Path to the private key for the client certificate. |
| `NATS_INBOX_PREFIX` | Both | Yes when using NATS | None | Prefix for private NATS reply subjects. |
| `SILO_ID` | All three | Models yes; server with events; bootstrap command | None | Id of the silo whose events and projections are used. |
| `DATABASE_URL` | Both | Models yes; server when projections are enabled | None | PostgreSQL connection address. |
| `OPENFGA_API_URL` | Both | Models yes; server with projections | None | OpenFGA permission service address. |
| `OPENFGA_STORE_ID` | Both | Models yes; server with projections | None | OpenFGA store used by this silo. |
| `OPENFGA_MODEL_ID` | Both | Models yes; server with projections | None | OpenFGA permission model used by this silo. |
| `MINIO_CREDENTIALS_FILE` | Server | No | Unset | Enables file storage with credentials read from this file. |
| `MINIO_URL` | Server | Required with MinIO credentials | None | MinIO object-storage address. |
| `SCANNER_URL` | Server | Uploads | None | Fixed private HTTPS endpoint ending in `/scan/upload`. |
| `SCANNER_CA_FILE` | Server | Uploads | None | Trusted scanner CA certificate file. |
| `SCANNER_MANIFEST_DIGEST` | Server | Uploads | None | Digest of the separately approved scanner database manifest. Missing or changed digest refuses scans. |
| `KUBECONFIG` | Server | Required for chat computers | None | Path to Kubernetes access settings. |
| `KUBE_NAMESPACE` | Server | Required for chat computers | None | Kubernetes namespace holding computers. |
| `TOKEN_SIGNING_KEY_FILE` | Server | Required with chat or budget checks | None | Path to the private token-signing key. |
| `TOKEN_ISSUER` | Both | Models yes; server with chat or budget checks | None | Name that appears as the token issuer. |
| `MODEL_DECISION_URL` | Server | No | Development URL in development; otherwise unset | Address of the models decision service. |
| `GATEWAY_COMMAND_URL` | Server | Signed service commands | Unset | Use the [gateway command listener](../agent-gateway/README.robot.md#signed-service-commands) in this installation. No fallback to Approver. |
| `PROVIDER_SECRETS_DIR` | Both | Models after switch-on | Unset | Shared provider custody directory. Without a static key, selects the managed gateway before setup. Required after switch-on; startup reads no keys. |
| `MODEL_STATE_DIR` | Models | Yes | None | Directory for model gateway state and usage records. |
| `MODEL_JWKS_FILE` | Models | Yes | None | Path to the [public keys](../../libs/auth/workloads/README.robot.md) used to check signed tokens. |
| `DEFAULT_PAYING_GROUP_ID` | Models | No | `installation-default` | Group charged for personal assistant use by default. |
| `MODEL_DECISION_PORT` | Models | Yes | None | Port for model budget decisions. |
| `TOOL_DISPATCH_PORT` | Models | Yes | None | Dedicated loopback port for approved tool calls. |
| `MODEL_GATEWAY_PORT` | Models | Yes | None | Local port for the AI gateway. |
| `AGENTGATEWAY_BINARY` | Models | Yes | None | Path to the agentgateway program. |
| `MODEL_KEY_FILE` | Models | No; refused after switch-on | `.keys/.openai-key` in the repository root | Legacy gateway key file. Any configured value after switch-on stops startup. A custody directory without a static key selects the managed route before switch-on; it never resolves the default path. |
| `MODEL_READINESS_PORT` | Models | Yes | None | Port used to check whether the AI gateway is ready. |
| `MODEL_UPSTREAM` | Models | No | Unset | Optional upstream address for the AI gateway. |
| `MODEL_GATEWAY_CONTROL_PORT` | Models | Yes | None | Private port for exact configuration replies; never forward it. |
| `BOOTSTRAP_TOKEN_FILE` | Bootstrap command | Yes | None | Private file where the one-time token hash and expiry are stored. |

Set `NATS_URL`, `SILO_ID` and `OIDC_EXPECTED_ORG_ID` to enable membership acceptance.
`SILO_ID` is the event silo; the OIDC setting pins the session organisation. Startup
refuses a NATS configuration missing either pin. Provision the silo's `EVENTS`
stream separately with the [event-store adapter](../../libs/event-store/README.md).
Without NATS configuration, authenticated membership requests return unavailable.
The process owns and closes its NATS connection. Set `NATS_NKEY_SEED_FILE`, `NATS_CA_FILE`, `NATS_CERT_FILE`
and `NATS_KEY_FILE` to mounted files for the command role, and set
`NATS_INBOX_PREFIX=_INBOX.command`; missing credentials fail startup. TLS and permissions use [ADR 0005](../../docs/adr/0005-nats-access.md).
Never put credentials in a URL or event. Fresh-silo qualification remains pending.

## Contract and verification

Session routes and `/ws` use `isOrganisationSession`. Routes that already report
503 without `OIDC_EXPECTED_ORG_ID` keep that response. Without that setting,
`/ws` and `/auth/logout` refuse valid sessions with 403, and `/auth/me` reports
`authenticated: false`. Development sign-in still works without the setting.
The first-owner claim uses the stricter installation-organisation check.

`test/identity/sessions/organisation-check.test.ts` scans all server source files. It refuses calls
to `isIdentityAllowed` outside `auth/routes.ts` and requires an
`isOrganisationSession` call in each API route file. It reads TypeScript syntax,
so imports, comments and strings do not count as calls. The first-owner claim is
an explicit exception; `/healthz` is public and outside `/api`.

`GET /auth/login` redirects to the provider. For an invitation with an old
session, `fresh=1` asks the provider to authenticate again before returning
to the same local invitation. Repeating `fresh` or `approval` returns 400
without starting a sign-in. Repeating `returnTo` selects `/`. A welcome
lookup failure also sends the browser home. Only the structured log receives
the checked cause. A refused browser sign-in clears both cookies and sends
only the [public reason](../../libs/protocol/identity/sessions/README.robot.md#sign-in-pages)
to the rejection page. An oversized session cookie instead returns HTTP 400
and a fixed explanation in plain text. A successful callback writes the current session at `/`
and expires the previous cookie name at `/`. The server checks only the current name,
including when older cookies remain on other paths. HTTP and WebSocket requests use
the same cookie selection and keep their own organisation and access checks.
`GET /auth/me` reports the session and optional profile `user.name` for display.
`POST /auth/logout` requires the exact configured Origin and a valid session for
the pinned organisation. Refusals clear no cookies or sockets. Success closes every
`/ws` connection on this server that used the exact cookie, with code 1008, before
waiting for the provider. The connection becomes unavailable synchronously, so pending
private delivery fails its existing connection check. Tracking holds only a cookie
digest and live socket references, removed when each socket closes; it is not a
persistent session revocation list. Other cookies, including another sign-in by the
same person, keep their connections. This tracking does not send sign-out to other
server processes. Browser tabs also share sign-out and
recheck their cookie when they return. Success clears the local cookie
and answers a top-level form POST with **303 See Other**. Its `Location` is the
provider end-session endpoint with `id_token_hint`, `client_id` and the configured
`post_logout_redirect_uri`; the response body is empty and marked `no-store`.
The ID token stays out of JSON, page JavaScript and logs. If provider logout is
unavailable (including older cookies without an ID token), a plain-text page says
only the OpenCrane session ended. `/auth/me` never returns the token.
Zitadel ends **all accounts in that browser**, returns without a chooser and
requires credentials on the next sign-in (which may first select a remembered
account); see the [live evidence](../../docs/process/signin-evidence.md).
Invalid callbacks return 400; `/ws` upgrades require a valid cookie and matching Origin.
The socket supports resumable member subscriptions and
[greetings and event checks](../../libs/protocol/connection/checks/README.robot.md).
It never appends events. The [JSON check](../../libs/protocol/json/README.robot.md)
preserves every field before the handler decides whether to subscribe, echo
a greeting or validate an event.

Browser sockets accept at most 20 messages per one-second window. The next message
closes with 1013 and the fixed reason `rate limit` before parsing or handling it.
Malformed messages count too. This temporary limit does not mean access was lost.
The 64 KiB buffered-byte limit and heartbeat are unchanged. Session, repeated
subscription and access refusals still close with 1008.
`websocket-auth.test.ts` checks real authenticated frames, the unhandled excess
message and a fresh time window. `realtime.test.ts` also checks malformed traffic,
refusals, slow consumers and heartbeats with the normal service fixtures.
See [protocol schemas](../../libs/protocol/README.md) for real request examples.

`POST /members/join` requires the encrypted session cookie, JSON and an `Origin`
matching the OIDC redirect origin. Example JSON:

```json
{"memberId":"alice","invitationId":"invite-alice","commandId":"join-alice","displayName":"Alice"}
```

The [typed result](../../libs/people/invitations/src/models/join-result.model.ts) is `joined` or `already_joined` (200, with
`memberId` and global `sequence`), `refused` (with a stable `reason`), or
`unavailable` (503). Missing/invalid/expired sessions return 401, an invalid Origin
or other session organisation returns 403, invalid command fields return 400,
and domain refusals return 409. Fastify rejects malformed JSON and oversized bodies
before command execution. Unknown fields, including client-supplied roles/silos,
are refused. Reuse the same command id and arguments after an ambiguous 503.
Acceptance reads member history and makes at most one conditional append to that
member's stream. It never writes PostgreSQL, OpenFGA or a command ledger. The
returned sequence lets a caller wait for a listener's projection checkpoint.
If the member stream changes during the final access check, acceptance reads it again
for both identity-bound and email invitations. A saved matching command returns
`already_joined`; another command returns `invitation_not_pending`. A changed inviter
still causes `inviter_authority_ended` before this recovery. No second join is saved.
`test/people/invitations/member-joined.test.ts` holds two accepts at this check and saves one join
before the other reads the changed member stream.

`test/routines/handoff/routine-handoff.test.ts` retains real PostgreSQL leadership for final-release
checks. Normal dispatch fixtures hold access-check time while real services reply.
The release matrix and scheduler success case also control native acquisition and
probe timers with Vitest; the deadline case advances that clock explicitly.
Real-latency and contention cases retain native timers and compare both monotonic
clock modes. A real 1.2-second monitor query must not cancel its holder before release.
Every injected release change must finish and the final append must return the expected status. Pending-start tests race handler entry against dispatch completion
and report its outcome, phase and safe leadership logs on an early refusal.
It uses separate NATS connections for commands and
projection reads. After its NATS restart, it waits until the projection connection
can read the saved stream before dispatching again. The lost-reply case still checks
the original occurrence, identifiers and start deadline, one send and one saved run.
The production scheduler entry also calls `createRoutineDelivery` with a checked due
receipt. That adapter carries the saved occurrence and turn id into the existing
composition, checks that the leader is still current, and waits for sender acknowledgement.
The deployed routines worker has no budget actor, computer wake, key custody or company
sender callback. Its explicit enabled setting therefore still refuses at startup.
`src/routines/delivery/routine-delivery-owner.ts` registers the already started actor for one event-store
connection and silo while the budget leader is alive. A second actor for that pair
cannot register. The models process creates this registration under its budget lock
and uses its current-leader check for routine Stop cleanup. The delivery adapter
accepts only that exact actor and store. It checks both budget and scheduler leaders
before preparation and during the existing checks after wake and before sender use.
The enabled routines worker remains closed because it has no authenticated path to
this owner or computer wake. This registration grants no scheduler claim or delivery.
[Own load checks](../../docs/process/evidence/ci-flakes-29.md).
See the [invitation contract](../../docs/architecture/events.md#organisation-members-and-teams)
for identity/expiry requirements, retries and the missing bootstrap policy.

```sh
npm test -- apps/server
npm run typecheck -w apps/server
```

Set `PG_TEST_URL` to a disposable PostgreSQL 17 database for the acceptance-to-members
test; it is explicitly skipped otherwise. It uses an isolated schema and real NATS,
then restarts the database connection and rebuilds the projection. Other command
tests prove races, durable retries after NATS restart, refusals with no append and
real read/append outages. Tests also cover Node startup, OIDC, upgrades and redaction.
The [acceptance evidence](../../docs/process/member-joined-evidence.md) records gate counts and untested conditions.
A deployed fresh-install sign-in journey remains unqualified by these local tests.
The process needs a listening port and outbound access to its OIDC provider and optional
collector, NATS, PostgreSQL and OpenFGA. Restart discards connections; clients reconnect.
Cookies survive only while their signing/encryption configuration and expiry remain valid.
Business recovery and replay use the event-store and projection libraries.

Dependencies: Fastify, ws, and the [auth](../../libs/auth/README.md),
[events](../../libs/events/README.md), [observability](../../libs/observability/README.md)
and protocol packages, plus event-store and Zod (MIT, existing pin). PostgreSQL
(`pg`, MIT), projections and authz now serve realtime reads; no new external component
was introduced. See the [architecture and plan](../../plan.md).

## Members realtime and shutdown

Set `DATABASE_URL`, `OPENFGA_API_URL`, `OPENFGA_STORE_ID` and `OPENFGA_MODEL_ID`,
plus `SILO_ID` and `OIDC_EXPECTED_ORG_ID`, to enable the members topic. The server
needs read access to the members projection and a LISTEN connection. Provision
and run the existing projection runner and OpenFGA handler separately; the HTTP
server does not become another projection writer. Existing projections must be
stopped and rebuilt once to populate the new change history and identity bindings.
Without configuration or permission, subscriptions fail closed.

Send `{"type":"subscribe","topic":"members","since":0}` on the tab's existing
`/ws` connection. Only one subscription per connection is supported. The server
resolves the session's issuer/subject to a joined member through the projection,
then checks current Owner/Admin events and the silo's `admin` permission through OpenFGA.
Cookie roles are ignored.
Ambiguous or absent identity bindings are refused. Old unbound joins need a bound
invitation before they can subscribe. Permissions are checked on each drain and
independently every 250 ms. A 1.5-second watchdog stops hung checks. Delivery
requires an unexpired access check, even while content is slow. Event-based
demotion or removal sends `refused` and closes; dependency failures close with
1013 during polling. Session expiry is checked there too. Members use the narrow
colleague read, which has no emails.

Version 1 replies are `member`, `ready`, `resync` or `refused`; every reply has
`topic`, `version`, `generation` and a safe integer `position`. A `member` contains the full row
at that position. Positions are global event-log sequences filtered to this silo's
members changes, so numeric gaps are normal. Apply rows in order, remember the
last applied position and reconnect with it. `ready` marks initial catch-up.
Positions ahead of the projection are refused. A resumed cursor includes the
generation from its last reply. A repaired replay bumps the generation, sends
`resync` at position 0 and closes with 1013; reconnect from 0. The original demo messages remain
separate from this versioned subscription protocol.

PostgreSQL delivers `members_changed` NOTIFY only after the projection transaction
commits. Its payload is a wake-up, never data or permission: the server rereads
ordered changes in pages of 100. A failed LISTEN connection fails subscriptions
closed; restart the server to restore it. Reconnect always rereads durable history.
Changes have no pruning yet. An equal online rebuild keeps its generation,
so clients retaining positions can resume without reloading.
Multi-replica fan-out over NATS core is **not implemented**.

`test/conversations/realtime/replicas/realtime-replicas.test.ts` starts two `main.ts` processes with distinct PIDs
and ports. They share real disposable NATS, PostgreSQL projections and OpenFGA.
The fixture sets `PILOT_RESTORE_READ_ONLY=true`, the existing read-only server
setting. It starts no chat bridge or child-request recovery worker. It saves its
own fixture events through the event store. The normal one-second shutdown deadline stays in place.
`test/conversations/realtime/replicas/realtime-replicas-readers.test.ts` holds an unrelated chat closer open and
checks that both member readers still deliver records and stop cleanly.
The existing PostgreSQL feed replays the accepted position and generation on the
second server after the first stops. A held database read places a saved change
during reconnect; changes before disconnect and after catch-up are checked too.
Saved removal and demotion refuse reconnect while both read services still grant
admin access. OpenFGA outage closes/refuses without protected delivery. Unrelated
conversation activity keeps the authorised member feed open. Projection repair
uses the existing resync and generation protocol.

The checker rejects repeated processes/ports, missing, duplicated, reordered or
changed deliveries, stale-generation acceptance and protected records around
refusal. Test annotations contain only process/member ids, ports, positions,
generations and close outcomes. Socket waits stop after five seconds; process
startup/shutdown use `test/support/process/process.ts` bounds. No production behaviour,
event/API names or access deadlines change.

`test/conversations/realtime/replicas/realtime-replicas-isolation.test.ts` gives two silos separate NATS,
PostgreSQL databases, OpenFGA stores and configured organisations. Both use the
same cookie secret, issuer, subjects, member ids and cursor numbers.
The test compares full member rows, including email, name, role and status.
A foreign cookie receives HTTP 401 because the redirect URI is part of its encryption
key. A locally encrypted session for the other organisation receives HTTP 403, as
do wrong and missing Origins. All fail before subscription. An authorised local session can reuse a numeric
position, but receives only local history. After B's projection repair, A's old
generation receives only a reset with position 0, generation 1 and close 1013.
B's full reload contains exactly its four changes. A's surviving process also
refuses saved removal while SQL/OpenFGA lag and closes during a real IAM outage.

Child startup, shutdown, setup and cleanup errors have canary checks. Cleanup
continues after a failing resource. Socket input is limited to 16 KiB per message
and 64 replies per connection; refused HTTP bodies are limited to 1 KiB.
Full replies stay in test memory; annotations keep the existing safe fields.
No event/API field or dependency was added. The unchanged `RISKY_FIELD_NAME`
expression in `tests/events/registry/test/security-rules.test.ts` still applies.
See the [two-silo run record](../../docs/process/p5-10-pr2/receipt.md).

P5-10 PRs 1 and 2 are process-level source proof only. Packaged replicas, budget failover,
gateway/live-view/browser/network isolation and scanner consumers remain NOT RUN.
Full row qualification still needs P5-5 and P5-6b. See the
[run record](../../docs/process/p5-10-pr1/receipt.md).

## Organisation integrations

`GET /api/my/tools` lists the same registered servers for a current member.
It returns only each server's name, id, the member's status and whether they
can open their own connection. It uses the saved grants, current published
policy and verified personal selection. The member can manage a saved profile
after a grant ends. See [Personal API keys](../../docs/api/personal-keys.md).

`GET /api/org/integrations` requires the encrypted session cookie, the configured silo and
organisation, a joined issuer/subject binding in the members projection, and current
OpenFGA `admin` permission (which includes owners). Cookie roles are ignored. Missing or
unavailable authority fails closed. The response follows the
[register contract](../../libs/protocol/tools/register/README.robot.md). It contains
event-derived server/source/tool/status rows plus `loadedAt`. Discovery metadata supplies
the server name and version when present, and registration keeps optional catalogue origin
separate from the remote/hosted transport kind. Old events replay with derived labels and
explicit “Version not provided” / “Not provided” copy rather than invented facts.

`DATABASE_URL` and the existing OpenFGA settings enable this route as well as members
realtime. The `mcp catalogue` projection must run separately; the server remains a
read-only projection client. The real-service test creates disposable PostgreSQL 17
databases and uses real NATS and OpenFGA:

```sh
PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres \
  nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/integrations/administration/integrations.test.ts \
    apps/server/test/tools/integrations/browser
```

The browser suite drives Chromium through Angular's development proxy into this route.

Sockets allow 20 application messages per one-second window and 16 KiB inbound
frames. Ping/pong runs every 15 seconds; a missing pong terminates the peer at the
next tick. Above 64 KiB queued output, the server drops further live deltas,
sends `resync` and closes with 1013. The queue can also contain one row being sent.
The projection retains every state: resume from the last position actually applied
by the client, not the last position the server attempted to send.

`SHUTDOWN_GRACE_MS` defaults to **10000**, a positive integer up to 2147483647.
The first SIGTERM/SIGINT closes the listener, sends WebSocket close code 1001 and
lets HTTP requests use the full grace period. No part is reserved by cutting off
requests early. After HTTP and sockets close, NATS, the feed and telemetry close
once. A clean shutdown exits 0; cleanup failure or expiry exits 1. At expiry,
remaining sockets are destroyed and cleanup is invoked if it has not started;
the next event-loop turn exits 1 even if a closer is still hung. Thus a timeout
reports incomplete cleanup, never success. A second signal exits 1 immediately.

For real Zitadel sign-in on the tailnet URL, use the [dev stack](../../infra/dev-stack/README.md).
Browser callback refusals clear both cookies and redirect to `/signin/rejected` with
one fixed reason code. API clients still receive 400 JSON. Provider discovery
failure also reaches that screen. `/auth/me` refuses expired sessions and sessions
whose organisation no longer matches the configured pin or an exact configured identity.

## Tracing and shutdown

[Server logging](src/runtime/logging.ts) retains the request method, redacted
path, host and remote port. [Shutdown](src/runtime/shutdown.ts) closes the
listeners before waiting for outstanding resources and traces.

[Server tracing](src/telemetry/README.md) owns the OpenTelemetry SDK.
`startTelemetry` defaults to disabled unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
It exports manual spans over OTLP/HTTP. Automatic request tracing stays off.
Call `shutdownTelemetry` on shutdown and supply an error callback to report failed flushes.
The callback receives the result of `logCauseSchema`. Keep original errors for
the logger and redact unsupported causes. If the callback throws, shutdown rejects
with the callback's error. Without a callback the wrapper ignores a failed flush.

## Conversation core

With the event store, database and access settings, the server exposes `POST /api/conversations`
(`id`, `conversationId`, `assistantId`, `mode`), `POST /api/conversations/:conversationId/messages`
(`id`, `text`, optional `executionMode: "memory_free"`), and GET on those paths.
The caller supplies stable event ids for
retries. POST requires the session's exact Origin. Only live silo members acting
for their personal assistant can create; conversation participants can read/post.
Owner/admin roles do not bypass private conversation access. List/messages reads
come from the `conversations` projection; prose is returned only after permission
checks. The messages response contains ordered event rows, a position, generation,
`computerState` (`ready`, `starting`, `recovering` or `not_applicable`),
`computerRecovered`, and the optional `computerLostAt` time. A lost computer stays
recovering until a new `computer.ready` event appears. A fresh ready computer sets
`computerRecovered`.

On `/ws`, subscribe with `{type: 'subscribe', topic: 'conversation', conversationId,
since, generation}`. Apply event rows by position; deltas append to their message
id, completed messages replace that message's text. `ready` marks catch-up;
`resync` requires restarting at position 0. Keep the last applied position and
generation when reconnecting. The server rechecks permissions throughout a stream.

The bridge runner also needs `KUBECONFIG`, `KUBE_NAMESPACE`,
`TOKEN_SIGNING_KEY_FILE` and `TOKEN_ISSUER`. The dev host uses a loopback Kubernetes
proxy with scoped Pod-proxy permission. Its separate `x-bridge-token` capability
never replaces Kubernetes authentication. Conversation prose is stored as plaintext
in events and projections. Keep backups in private operator storage. Memory facts
and personal answers retain their separate encryption and key custody.
[Qualification and limits](../../docs/process/bridge-evidence.md).

Creation defaults omitted `mode` to `agent_session` and records it immutably in
`conversation.created`. Direct creation binds exactly two active silo members and
no assistant. Unsupported modes return HTTP 400. The projection retains mode
on replay; older stored events without mode read as `agent_session`. New commands
always write mode. Changing creation arguments on a retry never changes the conversation.

Each conversation thread has an ordered report queue: at most 64 reports and
1 MiB, including the report being persisted; at most 64 queues per connection.
Exceeding either bound closes with 1013, “Report queue limit”. Threads acknowledge
independently. Reports retain global ids and per-conversation predecessor positions;
reconnect starts at the largest contiguous committed global position. Committed
payload digests are checked on both append and deduplication. Acknowledgements
name one report and never release another thread's pending start.

The start acknowledgement carries a fresh signed thread grant after a separate
server lifecycle command has acquired the computer-stream suspend fence. Each
command still makes one conditional append. Terminal reports trigger permanent
server closure, recovered by the watcher if the server stops between those commands.

## Tools offered with a chat turn

Models reads catalogue membership through its held leadership database session. A personal
credential can hold the spare connection without blocking these reads or pausing other tools.
The one-second catalogue read limit and leadership checks still apply. Models gives
personal profile locks a separate two-connection pool. The server uses its ordinary
pool for short renewal locks. Both release the profile lock and database connection
before calling the OAuth provider, then save under the same profile lock. The saved
claim permits one provider request; recovery reads its saved reply without sending again.

Turn building reads `sessionConfiguration` from `@opencrane/events`; see
[the session contract](../../libs/events/main/README.robot.md#session-configuration).
Current grants, spending checks and the short write access checks still run locally.

The bridge reads server ids from the MCP catalogue projection. It considers only
published rows, then reads each server's `mcp-<id>` stream once. It builds the current
policy and finds the latest discovery from those same saved events. It keeps a server
only when it is published and both the requester and assistant have the `use` grant.
It accepts servers without accounts and personal servers with a verified selection and
assistant consent. Personal assistants receive these tools in both Memory modes.
Team turns and turns without a binding get no list.

The bridge joins the saved discovery definitions to the current tool policy by name
and revision. It applies the requester’s personal choice before selecting tools.
It sends reviewed Allow tools and, when approval waiting is available, reviewed Ask
tools with a saved action review. Every offered tool has `costCents: 0` and a stored
definition. Block tools, missing definitions and server discovery results are left out. In particular, `discoverResult` is never sent because it may
contain instructions that nobody reviewed.

Each server is named `oc_` followed by the first ten hex digits of its SHA-256 id.
The bridge adds whole servers only. It skips ids that the computer would refuse,
server information over 200 characters, definitions over 32 KiB and duplicate keys.
The tool list is capped at 48 KiB and at 20 servers. It is also capped so the JSON
turn stays below 120 KiB, leaving room below the computer socket's 128 KiB limit.
The bridge counts the encoded turn, including its text and attachments, before
choosing tools. It logs how many servers did not fit.

The bridge saves the selected list beside that message's sent-turn record. Catalogue
reads and the final tool reads share a one-second limit. OAuth renewal finishes
between those reads and uses none of that read budget. The bridge calls
`prepareOAuthToolServers` from `@opencrane/tools-accounts/prepare-oauth-tool-servers`.
A failed personal renewal omits
only that server and logs the cause. Other tools still receive their normal access checks.
If the catalogue, event log or OpenFGA cannot answer, the bridge logs the cause and
a fixed reason, saves an empty list and sends the turn without `tools`.
One-second resends reuse that result, so a waiting turn does not repeat catalogue,
event-stream or OpenFGA reads. The list is an offer to Codex only. The gateway checks
every call again against current grants and tool rules, so a grant removal or a
change to Block still refuses a call after the turn starts.

A digest-matching start replay for an already closed turn is acknowledged without
new admission or a turn grant, including recovery after a terminal report but
before its lifecycle closure. Older journals without `previousSequence` replay
in global computer order and check continuity across conversations.

Permanent report refusals close with 1008 and a safe reason. The watcher logs the
computer id and reason, then stops reconnecting that computer for its lifetime;
other computers continue. Resolve the refused report before restarting the server.
Transient persistence failures still close with 1011 and retry from durable history.
Credential expiry closes with 4001 and reconnects with a fresh credential; only a
recorded report refusal stops automatic recovery.

### Chat UI reads and Stop

`GET /api/conversations` accepts `section=recent|archived` (default recent), `q`
(up to 100 characters), `limit` (default 20, maximum 50), and `cursor`.
It keeps the existing `rows` fields and adds `nextCursor`: null means exhausted.
Each request reads at most 100 candidates and checks access in batches of eight.
Reaching 100 returns 503 `list_incomplete`, with no rows or cursor. This fixed limit
also applies to lists with 100 or more allowed chats; retrying cannot finish such a list
until it fits within the limit. Complete scans choose pages only from allowed matches.
Empty successful pages always have a null cursor. Search matches a case-insensitive substring of the visible
first-message title, after access checks and decryption. No hidden totals are returned.
Saved archive choices apply only to the current join. Ordinary late joins start without
pre-join activity. Their `createdAt` is their current join time, including in personal
sessions. Personal-session rows keep the assistant and creator identifiers required
by the reply schema. Group replies omit `createdBy`, `groupId` and
`groupSnapshotPosition` from the original creation.
Initial and explicit shared-child participants keep their allowed creation details.
The list orders by each participant's visible activity position,
then their join position to break ties. Closed activity stays at the first close.
Signed cursors contain a hashed binding and two positions from the last visible match.
Denied rows never supply cursor positions or decide whether another page exists.
They use the cookie secret with the `conversation-list` signing purpose and bind silo,
requester, section, query, limit, projection generation and list revision.
Only authorised chats supply activity, participation and archive positions to the
revision. Its generation lookup reads one projection record; candidate reads use the
member activity index and a fixed limit. A second bounded read checks allowed positions
before release. Visible changes reset pages with 409 `list_changed`. Unrelated private
or denied activity leaves a complete scan's cursor unchanged. Read markers and token deltas do not reset pages.
Readers check access once per candidate; they never watch conversation content for access.
The website's conversations screen follows the cursor for Recent, Archived and title
search. Its workspace and direct rails show the first page and link to that screen for
older chats. Saved links search both sections within a fixed page limit.
Upgrades require the offline conversation replay before restarting readers and workers.

The [direct chat API](../../docs/api/direct-chats.md) supplies two-person creation,
messages, history, status and live updates. Direct messages never start assistant work.
Direct reads and posts return 425 `access_applying` when a recorded participant is
waiting for creation permissions. Current membership and recorded participants are
checked first. Applied permissions, missing chats and nonparticipants keep their
normal 403 refusal. Status reads keep their existing `allowApplying` behaviour.
History and status check access once before reading content. The list checks each
row's participants and OpenFGA permission once, with eight rows at a time.
Readers do not use an authority fence, the short check that detects access changes
before a write. Content reads can take longer than two seconds without an access timeout.
Socket polls run every 100 ms. Each socket keeps the conversation's creation facts.
Each poll checks the conversation feed position, projection generation and computer
record position with one small query. It reads chat rows and computer state only when
one of those values changes, then keeps the computer state for the next tick. This keeps
new messages and computer changes within the existing poll delay without repeating the
content queries on an idle page.
The server shares the OpenFGA client for each silo and permission model. It checks
access at subscription, then calls OpenFGA again only when a watched access record changes.
It watches member and participation stream positions and, for a team assistant, its team stream.
Personal sessions never watch conversation history for access. Initial participants are recorded
when a chat is created. Chat sockets watch later changes on the small participation
stream. Chat, live view, file and approval access check those saved changes before
OpenFGA catches up.
Each access poll has a 1.5-second limit and ends before reading content. Access
polling continues during a slow content read, so a member-stream removal still
closes the socket within two seconds without waiting for OpenFGA to apply it.
The first access check closes with 1013 if OpenFGA has not applied a change yet.
After a successful check, a later unapplied change keeps the socket open but pauses
message delivery while each poll checks again. If it stays unapplied for five seconds,
the server closes with 1013 so the browser reconnects. A member or team removal is
checked before this wait and still closes with 1008 within two seconds.
Reads use no authority fence. Writes read history with its own ten-second limit
before opening their short access check.

`GET /api/chat` returns the authenticated member id, display name, own role
(`owner`, `admin` or `member`) and personal assistant id (null while provisioning
or after an invitation without an assistant). `personalChatIssue` gives one reason
to hold the composer. Restore mode takes precedence. An invitation without an
assistant returns `unassigned`. For an assigned assistant, an unavailable chat
model returns `provider` so the website can offer setup during welcome. A ready
model still returns `welcome` until welcome is complete. While assignment is
pending, the check reports an unfinished welcome without looking for a model.
Once both the model and welcome are ready, it checks both use grants and spending.
The [private plan check](src/chat/README.robot.md) can offer a tested plan at
the organisation limit without enabling a paid send in the composer.
[Server and the private launcher](src/runtime/provider-mode.ts) both check
`PACKAGE_PROVIDER_MODE`. Only `1` requires managed calls and a dedicated personal grant
directory. This setting is independent of `PILOT_RESTORE_READ_ONLY`, which uses `true`.
A failed check returns `unavailable` while saved chats remain readable. This check
cannot reserve money, test the provider or replace the checks when a turn starts.
The socket checks a new assistant assignment once on the workspace subscription.
It skips that work during ordinary polls and on the Account budget subscription.
`chatContextSchema` checks this reply; its optional role keeps older replies readable. It requires live silo membership and `acts_for`;
it does not expose the organisation computer register. The `chat-context` socket
subscription uses the same context builder. It checks the issuer-bound session and
active membership before and after each read, and requires `acts_for` for the
assignment. It checks changes every 250 ms, with one read at a time and a
1.5-second watchdog. It emits the initial context and later assignment changes.
An optional `budget: true` subscription also reads the existing budget projection
and returns `memberBudgetSchema` in `budget`. Each reservation is filtered by the
session-bound requester before calculating the member’s own UTC-month amounts.
The monthly limit includes the installation limit inherited by an assigned
personal assistant, reduced by any smaller assistant or default paying-group
ceiling. A member with neither an assistant nor an assigned group ceiling gets
null.
Remaining cents subtract only this member’s reported charges and never go below zero.
Shared use can reduce available spending further. No other member’s totals, names, ids,
reservation details or admin finance records are returned. Changed budget values
use the same 250 ms poll, access checks and socket as assignment changes.
It closes on refusal, failed reads, expiry or excess buffered output. No
conversation or conversation authority fence is needed. Subscription tests use real
identity bindings for two active people, separate silos, denied assistant permission,
expiry and membership removal during a held context read. Conversation list rows
include an event-derived title and status, computed only after per-conversation
read permission. No administrative bypass grants access to private sessions.

`POST /api/conversations/:conversationId/messages` also accepts
`{id, stopTurnId}`. Only the original message author can stop that turn. It appends
one `agent.turn_stop_requested` event; retries retain their event id. The bridge
skips an unstarted stopped turn or interrupts its active Codex turn. The browser
freezes displayed text at the stop event's position, including after reload;
late reports remain in durable history without replacing that displayed partial.

Owner/Admin budget configuration uses POST `/api/org/models`, forwarded to the
single-writer actor with a short-lived signed command. Set `MODEL_DECISION_URL`
and the existing `TOKEN_SIGNING_KEY_FILE`/`TOKEN_ISSUER`. In development, the URL
defaults to `http://127.0.0.1:43001`. On a fresh stream the model process records
`installation-default` as its explicit personal paying group; installation can
override that seed with `DEFAULT_PAYING_GROUP_ID`. Stored defaults always win.
See the [budget contract](../../libs/models/README.robot.md#monthly-budgets-p3-13).

### Permission-scoped audit (P3-19)

`GET /api/conversations/:conversationId/history` requires live membership,
conversation read permission and returns only that requester's actions.
`GET /api/org/history` requires live Owner/Admin membership and returns safe
organisation metadata. Neither route decrypts text or approval details, nor returns
credential references, bearer material, raw arguments or gateway diagnostics.
Both routes load a page before checking current event-backed membership and
OpenFGA once. `GET /api/org/history/:auditId` does the same for one page of
related records. A removed or demoted caller receives a fixed refusal, including
when their access changes during the load or loading fails. Failed list and detail
loads wait for the same access check before returning an error. PostgreSQL gives each query a
one-second limit.
The access check reads only member and ownership history; it never reads the
conversation event stream or rejects the result because ordinary chat activity
arrived during the read. A missing membership receipt or permission outage refuses
the request. No audit read scans global event history.

Conversation filters remain `requestId`, `turnId`, `decision` and `before`, with
50 anchors per page. Organisation history also accepts `from` and `to` UTC times,
`type` family, `actorId`, `outcome`, `reference` and `limit` (20 by default,
at most 50). Detail accepts `before` and `limit` (20 by default, at most 50).
Both cursors are exclusive event positions. List rows carry no more than 20
related records and mark further evidence; detail pages can read all of it.
The `conversation` family includes each saved child publication once. Its event id
is the parent entry id. After the bounded page loads, the route checks current
parent and child read rights separately. The parent id and parent chat link require
parent rights; the child id and recorded result id require child rights. A removed
member cannot use an old cursor or entry id to recover these fields. Every history
route checks publication records, including records linked to another entry. The
projection keeps publications out of other entries' evidence. No history GET
decrypts the published text, reads a file, appends an event or starts a turn. The
event has no file receipt, so this read offers no asset count or asset link.
`test/audit/tasks/audit-child-publication.test.ts` also supplies a linked publication from
an older projection. It checks that a parent reader cannot see the child id or
result id when the row reaches conversation history.
Saved tool starts and observations use these same list and detail routes and metadata
fields. The [audit projection contract](../../libs/projections/main/README.robot.md) explains
their status meanings and the required replay for existing installations.
`test/audit/audit-dispatch.test.ts` checks these reads with real NATS, PostgreSQL and OpenFGA.
Decision and observed outcome are separate. An allowed request
with a saved tool start but no saved dispatch outcome reads `unknown`, even if a
generic effect reports success. The outcome filter and rebuild preserve this result. The
[shared response contract](../../libs/protocol/record/history/src/audit.ts) is strict and permits
only fixed readable reasons. Run the `audit` ops worker alongside the existing
projections. API startup enables these reads with the existing event store,
database, member feed and OpenFGA settings; no conversation encryption key is needed.

Tests: `PG_TEST_URL=… nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/integrations/administration/audit.test.ts
apps/server/test/audit/audit-browser.test.ts`. Browser evidence covers 1280/390px and
Loading/Empty/Unavailable/Outcome unknown with keyboard filters. Fresh-install
qualification is NOT RUN; this change does not alter or operate a dev stack.

The P3-2 approval endpoint is `GET|POST /api/conversations/:conversationId/approvals`.
GET restores safe decrypted cards and a session/conversation-bound CSRF token.
POST uses the [Protocol decision check](../../libs/protocol/tools/approvals/src/approvals.ts).
It accepts only `approvalId` and `decision` (`approved`, `rejected` or `retry`).
A retry also needs a fresh eligibility check on the original call. A successful
decision returns `{status: 'appended'}` without a sequence. The route requires the
requester's authenticated session, current authority, exact Origin and `x-csrf-token`.
Missing and inaccessible approval ids both return HTTP 403 `{status: 'refused'}`.
Invalid decision input still returns 400; unavailable dependencies still return 503.
The approval privacy test uses the same authorised caller for missing ids, another
requester's approval and an approval from another conversation.
409 means the decision lost its conditional append; 428 requires step-up; uncertain
transport or persistence needs Check status, never an automatic repeat of an effect.
A required step-up uses `/auth/login?approval=<id>&returnTo=<local-path>`, OIDC
`prompt=login`, `max_age=0`, and verified `auth_time` within five minutes. The flow
binds the original cookie, requester and approval; missing, future or stale evidence
refuses. The resulting session authorises only that approval's step-up check.

Run the approval tests against a local PostgreSQL instance.

```sh
PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres \
  nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/approvals/decisions
```

After building the web app, set `APPROVAL_BROWSER=1` for the same command to include
Chromium at 1280/390px.
These fixtures create disposable NATS/OpenFGA instances and private Postgres databases.
They do not use the shared dev stack or a paid upstream.

The model process ignores `MODEL_MCP_ROUTES`. Dispatch uses saved publication records. Catalogue watching reads bounded remote
catalogue rows independently of the empty operator route list. Approval reviews need no conversation key.

Read-only desktop sessions use `POST /api/conversations/:id/view` and
`/ws/conversations/:id/view` for the WebSocket. The POST requires the session, exact Origin and
`x-opencrane-view: 1`. Both routes log refusals with no valid organisation session without adding an
event, including WebSocket capacity refusals. They save exactly one
`computer.view_refused` for a valid session, including missing or hostile Origins. Redeem the ticket
once as WebSocket subprotocols
`binary, <ticket>`, with the same session and Origin. The member must be active in
the installation, participate in the open assistant chat and have OpenFGA read access.
The chat check reads current membership after the permission replies arrive.
The computer must be ready. The server uses `KUBECONFIG`
and `KUBE_NAMESPACE` for its private Pod stream. See the
[live-view contract and evidence](../../docs/process/live-view-evidence.md).

`ViewSessions` owns unused tickets, opening capacity, active session release callbacks
and pending stop audits. `open` returns its opening place in `finally`, including
failed upgrades. `ownSession` returns the release callback used by `stopSession`;
repeated release cannot free another session's place. Shutdown stops active sessions,
discards tickets and waits for their stop audits. `LiveViewSession` owns one session's access watch, expiry timer and single stop.
The existing named upgrade, start, desktop, bridge and stop functions remain in
`view.ts`; they pass the session explicitly.
Tickets can be redeemed for 15 seconds. A view lasts at most two minutes and never
outlives its sign-in. `ViewLease.watchAuthority` owns each in-flight check from its
increment through its `finally` decrement. `ViewDelivery` still gates every send.

Live-view access checks run every 250 ms with a 1,200 ms deadline. An explicit
chat access refusal or closure ends the check as soon as the server confirms it,
even if another read is still waiting. These denials close the viewer with 4003 and
`access_changed`. Remaining reads keep error handlers attached after the check ends.
An unavailable read or a timeout still grants no new lease. An existing lease
allows desktop bytes for at most 1,500 ms from its successful check's start.
Ten seconds without a valid lease closes the viewer with 4503.

The `live-view-activity`, `live-view-unavailable`, `live-view`, `live-view-delays`
and `view-lease` tests cover these decisions. They include a held desktop read
during member removal, continued frame delivery attempts, and a chat read denial
beside a slow computer read. Losing chat access closes a view within two seconds.

## Remote MCP registration (P3-3)

[Server](src/integrations/routes.ts) checks the administrator and the origin of
a registration request before calling [Tools](../../libs/tools/catalogue/README.robot.md#registration).
The [gateway installer](../agent-gateway/src/discovery/install-worker.ts) asks
[Tools](../../libs/tools/credentials/startup/src/hosted-registration-review.ts)
to review hosted registrations before discovery.

An owner or admin can use `GET /api/org/integrations/registry?search=...` with
one name search (2 to 80 characters after trimming). It sends only that term
and the fixed filters `version=latest` and `limit=100` to the
[official MCP Registry](https://registry.modelcontextprotocol.io/docs)
at `https://registry.modelcontextprotocol.io/v0.1/servers`. The request has a
five-second deadline and a 1 MiB response limit. It follows no redirects.

[Protocol](../../libs/protocol/tools/installation/src/registry-query.ts)
checks the search term before [the route](src/integrations/registry-search.ts)
performs the HTTP request.
[Tools](../../libs/tools/registry/src/registry-search.ts) checks the reply.
A successful search returns `{ rows: [{ name, description, version, locator }] }`.
The first page supplies at most 20 distinct direct HTTPS addresses for active,
latest Streamable HTTP entries. The server ignores package commands, icons,
provider headers, templates and publisher links. It never contacts a listed
address during search. A result does not confirm DNS, protocol support or
approval. Registration still applies the address and discovery checks below.
Invalid queries return 400. If the public service is unreachable or the page
cannot be read, the route returns 503 and manual registration stays available.

Owner/Admin `POST /api/org/integrations` accepts `{locator}` with the exact session
Origin. It conditionally appends one registration per normalised HTTPS source and
returns `{serverId, changeRef}` with HTTP 202. Repeating the same source, including
concurrent requests, returns the same reference. GET
`/api/org/integrations/:serverId/discovery` reads event-backed status and immutable
inventory. GET `/api/org/integrations/discovery?locator=<encoded-source>` reconciles
a lost registration reply without creating anything. Both require current admin
access. HTTP 400 refuses the source; 503 is an unknown outcome requiring status.

[Agent Gateway](../agent-gateway/README.robot.md#catalogue-installation) reads saved
registrations and records the result. Server has no route for the installation identity.
If the gateway is offline, registration stays pending until the worker resumes.

Registry search, registration and personal connection setup import `remoteEndpoint`
from [Isolation](../../libs/isolation/README.robot.md#address-checks). Remote discovery
uses the same library to check each DNS answer before connecting.

The OC1 guarded transport source is commit `10abd0ef6182f36bec13d8f1358e43b15ead7cd5`.
Every HTTPS connection checks all DNS answers, pins its checked address and verifies
the original TLS hostname. IP URLs, credentials, queries/fragments, redirects,
private/reserved addresses and session/legacy MCP are refused. MCP 2026-07-28 and
complete discovery metadata are mandatory. Per-request fields use `params._meta`
with `io.modelcontextprotocol/protocolVersion` and `clientCapabilities`; server identity
comes from `result._meta['io.modelcontextprotocol/serverInfo']`. The full locator query
is redacted before authentication or validation. Limits: 1 MiB request, 4 MiB response,
30 seconds for the whole discovery including DNS, ten pages, 100 tools/page and
1,000 tools total. Definitions are at most 32 KiB each and 512 KiB together;
discovery metadata is at most 64 KiB and the inventory event payload 900 KiB.
Duplicate accepted tool names, duplicate JSON keys, malformed page envelopes and
repeated cursors reject the inventory. Individual malformed Tool declarations are
excluded; valid siblings remain available for review. This follows the explicit
per-tool rejection rule for `x-mcp-header` in the
[MCP tools specification](https://modelcontextprotocol.io/specification/2026-07-28/server/tools#x-mcp-header)
and applies the same isolation to other invalid declared fields and schemas.
`rejectedTools` records only a safe name (when valid), the definition digest and a
fixed reason code; it never stores rejected definitions or upstream validation errors.

Input schemas require an object root. Output schemas may describe arrays, scalars
or unconstrained values (`{}`). Accepted definitions are stored as immutable JSON
strings, including output schemas and extension fields; the complete definition
contributes to its revision and the inventory digest. Ajv 8.20.0 (MIT, licence
checked locally) validates JSON Schema 2020-12 (default) and draft-07 without
fetching references. Unsupported dialects and unresolved references exclude the tool.
Header annotations require token names, no control characters, case-insensitive
uniqueness and only declared string/integer/boolean types. They may appear only
along a chain of `properties` keys from the input root. Integer argument range
checks belong to the later call path; discovery never invokes tools.

Discovery reads `_meta['io.opencrane/costCents']` and `_meta['io.opencrane/review']`
with the discovered-tool event validators. Cost must be exactly zero, including before
JSON number rounding. Review details use the existing strict action, consequence,
targetArgument, fields and stepUp schema. Discovery requires an explicit boolean stepUp;
only saved legacy events retain the false default. Missing declarations stay absent; hints and
admin choices never supply them. Malformed declarations exclude only that tool with
`invalid_tool_cost` or `invalid_tool_review`, without validation errors or rejected values.
The original lossless definition and digest include the declarations. Metadata changes
therefore invalidate review and hold the whole server through the existing catalogue fold.
Successful credential-free remote discovery saves `connectionId: installed-<serverId>`
and `accountMode: none`. Retries and worker restarts retain that saved reference.
During remote discovery, HTTP 401 records `discovery_sign_in` (needs input) and
403 records `discovery_denied` (failed). Older `connection_required` records can
mean either. Discovery uses no personal or company account.
`test/tools/catalogue/review/tool-declarations.test.ts` covers parsing and policy. `test/tools/integrations/administration/registration.test.ts`
covers register → discovery → tools GET → exact Allow/Ask review and projection rebuild
through product APIs, using the local TLS fixture and no seeded discovery for that server.
Fresh-install qualification remains NOT RUN.

Discovery leaves tools blocked and unpublished. A sign-in challenge stops discovery
before publication or grants. The local HTTPS,
DNS rebinding and browser fixtures use no external MCP endpoints. Run
`PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres npx vitest run libs/agents/catalogue/test/inventory.test.ts apps/server/test/tools/catalogue/mcp-discovery.test.ts apps/server/test/tools/integrations/administration/registration.test.ts --maxWorkers=2`.
See the [qualification receipt](../../docs/process/p3-3-mcp-discover.md).

## Personal tool offer preparation

[Tool selection](../../libs/tools/offers/src/offer-assembly.procedure-step.ts) reads the requester grant, assistant grant and verified account
selection concurrently once the saved server review is available. All results are
required before exposing a tool. The selection reader retains its own saved-history,
current membership, grant, profile, configuration and expiry checks. No permission
result is reused across requests. The bridge retains its 1,000 ms build limit and
safe empty offer on dependency failure. `bridge-turn-tools.test.ts` holds each
independent grant check for 600 ms and requires the first frame to contain the
reviewed definition. Denials and unavailable services still omit the tool.

## Conversation uploads

GET checks for `file.uploaded` events not yet covered by the `files` checkpoint.
`fileListApplying` in `@opencrane/files-delivery` reads both worker checkpoints and matching uploads from
`conversation_feed` in one database snapshot. It then reads the conversation event
stream only after the later of the `files` and `conversations` checkpoints. This
avoids replaying old messages when checking an empty or already available list.
Rejected uploads, delivery receipts and other chat activity do not hold up the list.
A missing or invalid checkpoint stays applying. Until the files worker covers an
upload, GET returns HTTP 425 with `{status: "applying"}` and `Cache-Control: no-store`.
It returns no partial list. POST confirms the saved event with HTTP 201.
When a member's scan found no malware using an overdue list, the receipt, Files
and chat include the [saved warning](src/files/README.robot.md).
The route uses the existing read access check once, without a write authority fence.
The regressions in `test/files/delivery/file-upload-failures.test.ts` hold back the files worker
and check the immediate read before and after running it. They also keep old
content unavailable to prove that the list uses projected history. The unchanged
100,000-message tests check personal and child readers during unrelated turns.

`test/files/delivery/upload.test.ts` retries only HTTP 425 with `{status: "applying"}`, for up to
five seconds. It runs the files worker between attempts because the fixture has no
background worker. The saved-file assertions stay unchanged. The held scan stays
blocked through the list check, so that check still proves unscanned files are absent.

The [upload API](../../docs/architecture/upload-api.md) documents raw-byte POST
and replayable GET on `/api/conversations/:conversationId/files`. Enable it with
the chat configuration, `MINIO_URL` and `MINIO_CREDENTIALS_FILE` (a rotating,
bucket-scoped STS lease), `SCANNER_URL`, `SCANNER_CA_FILE`, `TOKEN_SIGNING_KEY_FILE`
and `TOKEN_ISSUER`. Missing scanner settings refuse uploads with typed 503. Provision private `quarantine` and `files` buckets and run the `files`
projection separately. The computer receives clean bytes through the server's
bridge and holds no object-store credentials. [Evidence and qualification](../../docs/process/upload-evidence.md)
cover real-service tests and the pending fresh-install journey.

## Authorised screenshots

`POST /api/conversations/:conversationId/screenshots` takes no body. Supply the
session cookie, exact configured Origin, `x-opencrane-view: 1` and a stable
`idempotency-key`. The server checks the same chat access and computer as the
live viewer before capture and again at the file append. The
existing namespace-scoped authenticated desktop proxy supplies one framebuffer;
there is no caller-selected URL, path or encoding. The server uses `viewerStream` and
`desktopStream` from `@opencrane/computers-rfb/streams` for live views. It uses
`captureDesktop` from `@opencrane/computers-rfb/capture` for screenshots.
Dimensions are at most 4096 per axis and at most 4 MiB of raw pixels,
with a ten-second framebuffer deadline and at most four concurrent captures per server.

A clean scan stores a PNG using the existing 20 MiB file path and appends one
`file.uploaded` with capture metadata. Success is 201; input, access, scan and
capacity failures return 400/401/403/422/503, and append conflicts return 409. Retry
an uncertain command using the same key. Participants reopen screenshots through
the authenticated file-view endpoint; ordinary uploads retain creator-only access.
No Kasm credentials, public image URL or signed object-store URL reaches the browser.
Enable both existing desktop and upload configurations. No extra service is needed.

Run `PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres npx vitest run apps/server/test/computers/desktop/screenshots.test.ts --maxWorkers=2`.
After the web build, `SCREENSHOT_BROWSER=1` with the same database runs
`apps/server/test/computers/desktop/screenshot-browser.test.ts` against disposable real Kasm, scan
and storage fixtures. It requires the existing `ocn-upload-computer:test` image.
See the [P3-18 evidence](../../docs/process/p3-18-screenshots.md) for remaining qualification.
[Models](../../libs/budgets/reconciliation/src/effect-access.ts) checks
current membership and permission when an administrator reviews an uncertain charge.
[Server](src/effects/routes.ts) handles the session, origin and request token.
Owners and admins can list and inspect uncertain charges with
`GET /api/org/effects` and `GET /api/org/effects/:permitId`, then submit attested
receipt evidence with `POST /api/org/effects/:permitId/resolve`.
Both GET routes read the saved spending records with their own ten-second limit,
then check current membership and OpenFGA once before returning them. A removal
during the read returns 403 even if the member table and OpenFGA are still behind.
POST reads budget and effect history with its own ten-second limit before starting
its two-second access checks. It rechecks both HTTP and event-backed membership
immediately before its unchanged conditional append. Removal during history refuses
the write even when the member table and OpenFGA have not caught up.
[The resolution contract](../../docs/process/p3-15-reconcile.md) specifies the
CSRF token, optimistic sequence and pending settlement state. No screen is added.

`GET /api/org/effects/:permitId/changes/:commandId` recovers an original resolution.
Both ids use `[\w-]{1,200}`. Success is 200 `{status: "recorded", receipt}` with
only `changeRef`, `eventId`, `position`, `time`, `resolvedBy`, `outcome` and
`settledCents`. These are saved event values, not current settlement progress or
proof of an external action. A later observation or equal amount cannot replace them.
The route loads the permit's effect history under a ten-second deadline, then checks
current Owner/Admin membership, exact IAM receipts and admin permission once.
The same check runs after failed loads. Demoted original callers have no exception.
All replies use no-store. Missing sessions receive 401; malformed ids 400; access
refusals 403; overlong URL ids 414; absent changes 404 `{status: "not_found"}`; failed history, invalid
records or unavailable IAM 503 `{status: "unavailable"}`. Neither 404 nor 503 allows
resending. GET appends nothing and performs no settlement, release or external call.
`test/administration/effect-change.test.ts` covers races, lost replies, restart, duplicate expiry,
replay, safe fields and successful/failed-load access checks using disposable services.
Settlement progress and fresh-install qualification remain later work. Audit metadata
is described in the projection package contract.

`GET /api/org/effects/:permitId` preserves its existing fields and adds
`resolutionReceipt`: null without a saved resolution, otherwise the same seven
strict fields as the change read above. The receipt identifies the original event,
date and resolver, separately from current settlement and holds. It does not show
settlement progress or audit metadata. Invalid or ambiguous resolution records return
fixed 503 `{status: "unavailable"}` after current access is checked. Removal or
demotion returns the same 403 for existing, missing and foreign permits, including
failed loads. History finishes before the one access check; reads use no write deadline.
The tests above also cover these detail responses, conflicting settlement, slow
history and unrelated chat activity. No new event or dependency is needed.

Flat group administration is available through the [groups HTTP interface](../../docs/api/groups.md).
[Group request checks](../../libs/protocol/people/groups/README.robot.md)
validate the body and the optional path identifier. The [route](src/members/group-routes.ts)
passes the completed request to `@opencrane/people-groups`. Missing membership is
refused. An unexpected failure logs the route and error category before replying
with HTTP 503. Neither the group name nor the submitted body belongs in this log.

Group list, group detail, group command status, ownership and ownership command
status GETs load their results before checking current event-backed membership
and OpenFGA access once. Event history loading has its own ten-second deadline.
These reads do not use `authorityFence`, compare stream positions or read wildcard
subjects. They keep the existing Owner/Admin rules and ownership step-down
status exception. All replies use `Cache-Control: no-store`.

`test/people/groups/group-ownership-reads.test.ts` covers all five GET routes with more than two
seconds of simulated loading, removal during loading before OpenFGA catches up,
and unrelated chat activity. It also checks finite event-read deadlines and no
wildcard reads. The slow-read cases check that no stream-position checks run.
From the root, run the following command with `PG_TEST_URL` set:

```sh
nice -n 10 npx vitest run apps/server/test/people/groups/group-ownership-reads.test.ts --maxWorkers=1
```

Fresh-install qualification is NOT RUN. This is the read-ordering part of #109;
the accepted design is [in the spending and overview note](../../docs/specs/phase-4/p4-26-spending-overview.md).

## First-owner bootstrap (#12)

A production install generates one random 256-bit token with a 24-hour expiry:

```sh
SILO_ID=acme BOOTSTRAP_TOKEN_FILE=/var/lib/opencrane/bootstrap/token.json \
  npm run bootstrap-token -w apps/server
```

The customer package's `setup.ts` command uses the same `createBootstrapToken`
function and the same hash-file contract.

Run under the server's Unix account. The command creates a private directory
(0700) and file (0600) outside the repository, writes only a SHA-256 hash, silo
and expiry, syncs it, then prints the token once to stdout. Run in a private
terminal with output capture disabled; never put the token in argv, a URL, logs
or events. An existing file is refused, so repeated installation cannot rotate
credentials silently. For an expired or lost token on an unclaimed silo, the
operator may remove that private file and rerun the command. Event history still
prevents a new claim after any membership history exists. Back up the event store;
losing this hash file after a successful claim does not reopen bootstrap.

Set the same `BOOTSTRAP_TOKEN_FILE` and `SILO_ID` on the server, along with its
existing NATS credentials and required `OIDC_EXPECTED_ORG_ID`. The server reads
this file only during an unclaimed installation, verifies private permissions
and ownership, and fails closed on missing or invalid material. It does not
write business state to the file or PostgreSQL. Open `/claim`, sign in through
Zitadel, enter a display name, contact email and token, then choose **Claim this
silo**. Email is contact data; the encrypted authenticated session supplies the
identity. The token input clears after submission and is never saved in browser
storage. A successful claim returns HTTP 201 and records one event; reactions
provision the personal assistant, owner/member OpenFGA tuples and model grants.
The model process seeds `installation-default` (or `DEFAULT_PAYING_GROUP_ID`)
as the default personal paying group using its existing budget events.

`POST /api/silo/claim` accepts only `{token, displayName, email}` with an exact
same-origin session. The token creates the first owner of a fresh silo: any
membership history, including pending invitations and removed members, disables
this path. An existing member cannot use it to gain ownership. This follows the
owner decision on #12; it is not a recovery or promotion command.

Identity bindings live on member streams. The same conditional append requires
expected sequence zero across `member-*`, including every identity's binding
stream, using NATS' native subject-filter expectation. A membership write between
the history read and append therefore refuses the claim without recording an
event or consuming the token. No projection freshness is needed for this check.

Refusals include `token_used`, `owner_exists`, `members_exist`,
`token_expired`, `wrong_token`, `wrong_organisation`, `concurrent_claim`,
`no_session`, `wrong_origin` and `invalid_request`. Five submissions per minute
share a process-wide installation budget across identities; HTTP 429 carries
`Retry-After: 60`. This bounds failed attempts and in-flight races. Deployments
with multiple server replicas must also apply a shared ingress rate limit.
HTTP 503 means the outcome is unknown; do not assume ownership or repeat effects.
A later submission consults event history and cannot create a second owner.
All claim replies use `Cache-Control: no-store`.

The existing dev stack retains its explicit invitation/join owner bootstrap
for the privately configured owner test user; see its [instructions](../../infra/dev-stack/README.robot.md#zitadel-sign-in).
This production token path never uses the dev external-identity exception.
Ownership transfer remains #24. The production install uses the token method alone.

```sh
PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres \
  npx vitest run apps/server/test/identity/bootstrap/bootstrap-token.test.ts apps/server/test/identity/bootstrap/bootstrap-claim.test.ts apps/server/test/identity/bootstrap/bootstrap-browser.test.ts --maxWorkers=2
```

Tests use disposable NATS, PostgreSQL and OpenFGA plus Chromium at 1280/390px.
[Evidence and remaining live qualification](../../docs/process/bootstrap-token-evidence.md).

## Idle polling

The chat watcher checks the global event position every 250 ms. It skips conversation
and computer history when that position is unchanged and the last pass found no
pending message or file. The conversation table must have processed that event
position before idle skipping starts. A failed read or pending work keeps retries enabled.

The bridge and chat closure read computer history through `history` from
`@opencrane/computers-lifecycle`. Chat and routine wake requests use `resumeComputer` from
the same library. A routine supplies the expected computer ID, generation,
deadline and cancellation signal.

During a pass, sessions share their assistant's computer history. The watcher checks
that stream's latest position first and reuses the saved history when it has not
changed. The assistant's kind is saved after its first successful read because it
cannot change. A failed creation read is logged once for that assistant and never
allows delivery with an unknown kind. Only a waiting message keeps that chat pending.
An assistant without a computer waits for its computer stream to change before its
unchanged chats are read again. This does not keep the 250 ms polling loop busy.
Created and closed chats are read together through an index on the organisation and
event type, so each pass does not scan every reply row twice.

The watcher remembers each chat's last stream position. It skips
unchanged chats unless delivery is waiting for the computer to accept a turn,
uploads remain, the computer changes, or the connection closes. A failed read does
not save that chat's position, so retries still read it. Closed or unlisted chats are
removed from the cache. The cache stores connection numbers and releases closed sockets.
Each connection remembers the last turn sent for each chat and when it was sent.
An unaccepted turn is sent again at most once per second on that connection. Resends
stop when `computer.turn_started` records acceptance. New Stop requests still reach
an accepted turn. A new
connection sends pending turns again, including turns already accepted before the
connection closed. These are delivery checks; turn admission keeps its separate
access checks on the small streams that grant permission.
When a final report appears before its turn close, recovery checks the computer
history again before issuing another close command.

The first pass after restart always runs. Failed event-position or table reads are logged
and retried after 250 ms. An unexpected watcher failure logs a fatal error and exits
the server with status 1 so its supervisor can restart chat delivery.

For polling and shutdown, the
[local reporter](../../libs/budgets/settlement/README.robot.md#local-usage-reports)
supplies the silo, its event store and one `reportUsage` callback. The reader
does not receive the actor's spending settings or admission operations.
Use one [Gateway reader](../agent-gateway/README.robot.md#gateway-usage-file)
for the 100 ms ticks and the final read. Pass its file path to the child.
[Budget](../budget/src/usage/poll.ts) checks the writer session before
the process starts the catalogue and configuration checks. Only a healthy
Gateway continues to the NATS metadata check and the usage reader. The
process detects broker outages even when idle and restarts after 15
seconds. After a successful read, Budget
checks the original session again before changing month and before expiring
reservations. If any of those three session checks fails, close the private
listeners before stopping the Gateway child. The process exits with an
error and never retries the lease as a broker outage.
On SIGTERM or SIGINT, stop Agent Gateway and wait for both pipes and all file writes.
Check the original PostgreSQL session again before reading from the same offset.
Only the active budget writer can save those final reports. Release the lease after
the listeners close. A lost lease, a failed save or an incomplete last line must
end the process with a failure. An abrupt Pod loss can still discard local data.
[Process tests](test/models/startup/models-main.test.ts) cover these shutdown checks.

## Private team turns

Team messages default to restricted execution. Only `executionMode: "memory_free"`
selects shared tools and persistent thread state. Personal turns stay memory-free.
Admission checks modes and private thread reuse before opening the existing four
small access streams. Context is rebuilt after admission with the ten-second chat
history budget. It contains only the requester's earlier completed exchanges,
up to 24 KiB, and time-only records of unfinished work. It is never stored.
The [HTTP contract](../../docs/api/shared-assistants.md#private-turns-and-memory-free-turns)
and [check record](../../docs/process/p4-14-private-turns-evidence.md) give the details.

## Shared child turns

After admission, the bridge checks that the saved creation and admitted
`sharingClass` agree. A mismatch closes the turn as failed with `Turn context
mismatch` and releases no token or context. Shared turns use `sharedContext`,
never the requester-private reader. History loads through `chatHistory` under its
ten-second deadline, outside the two-second access check, and reads no parent or
private session. A failed shared read closes the turn with `Shared context unavailable`.

The child creation class makes its human messages and admitted assistant replies
shared content. Only text or Markdown from completed exchanges is selected, across
senders. Stopped, failed, unfinished or lost exchanges retain time only. No sender
names, emails or profiles are added. Newest whole exchanges fit within 24 KiB of
JSON, with `omittedExchanges` counting older records. The first saved start report
sets the cutoff, so rebuilding and retrying cannot add later reports. Context is
sent only in the grant acknowledgement and is never saved as another event.
The first input remains the copied message named by `origin.firstInputId`.

`shared-assistant.test.ts`, `shared-child-reports.test.ts` and
[the Computer channel checks](../computer/test/bridge/sessions/private-turn-channel.test.ts)
cover delivery, class mismatch, selection, limits,
retry, parent/private canaries and computer wording. No model calls are needed.
Fresh-install qualification remains NOT RUN; creation and follow-up commands are
separate work.

The server derives `sharingClass: shared_only` from the saved child creation and
records it on the child start report and `computer.turn_started`, separately from
`executionMode: restricted`.
The start report must carry that class; a private conversation cannot claim it and
a child cannot start without it. The server signs the class into the turn pass, and
the models process checks it against the saved start. Shared turns cannot call MCP
or memory routes.

The bridge journal keeps the class with its start report. On restart, an unfinished
restricted start is failed and is not dispatched again. A new human message is
needed to start new work.

## Personal paying group summary

Personal turn admission uses the event-store `budget-payer` summary with `keep: 4`.
It parses each `budget.ceiling_set` with the existing `budgetDetails` schema. The
newest global ceiling event with a default paying group supplies the payer. Scoped
ceilings and global ceilings without a default do not replace it. No default still
raises the existing `ReportRejected` message. Each admission catches up first,
outside its access check. A warmed summary reads only new budget events.

`test/conversations/turns/admission/personal-payer.test.ts` covers changed defaults, skipped scoped ceilings,
missing defaults and at most two new budget rows after warming a 500-event stream.
`test/budgets/administration/effects.test.ts` covers resolution after a long history read and member
removal during that read, through the real HTTP route and disposable services.

## Chat summary and report writes

Message commands can save up to 100 ids of clean uploads by the sender in the same
conversation. A files-only message has empty text. File history is read with its own
ten-second limit before the short write access check. The saved ids stay with the
plaintext message event. Retried commands compare text and ids; old events without
ids remain readable. The bridge passes only that message's files on new turns.

Report reads do not load participation history. Turn starts check the small participation
closure summary separately, before deciding whether to start or repeat a turn.
The report summary's position still belongs only to the conversation stream.

Browser commands, Stop polling, reports and turn commands share the server's `chat` summary, built on the event
store's stream summary. The server keeps up to 64 conversations per store connection and rebuilds a dropped summary from
the first event. Each call reads through the latest saved event before copying
its facts. History reads have their own ten-second limit and finish before turn
admission starts its access check.

The summary indexes every saved event id, including reports, and keeps its first
position. A command that reuses a report id is refused even after NATS forgets
its duplicate entry. Each compact report id and position counts as 64 bytes plus
twice the id length in the existing 32 MiB cache budget. Browser command ids
still count as at least 256 bytes each.
Stop and terminal rows use 512 bytes each. They contain no reply text. Stop polling
reads these rows and new events, without rescanning earlier reply pieces.
Command retries still verify the original saved event. New commands still use one
conditional append after fresh access checks.

Chat command facts and Stop polling share the report summary, but do not consume
memory context. A failed memory fold is retained in the summary and counted in
its size. `readChatFacts` still throws that failure before returning any facts;
ordinary commands and Stop can continue to read their compact event facts.

The summary keeps the first conversation creation, the first message's raw author
and execution mode for each event id, closed turn ids, and report positions by
computer and report sequence. It keeps no message or reply text. The newest stored
report supplies that computer's last report sequence; the first matching report
supplies the replay position. Callers parse the copied fields with the existing
schemas. Replies without `previousSequence` still use the whole-log
`reportPosition` check for old journals.

`recordReport` checks a repeated report by reading its saved position. A verified
repeat returns `duplicate` without calling `append`. A new report passes
`historyChecked: true` and the summary's sequence to the unchanged conditional
append. It checks the digest of the event at the returned position, including its
id, and keeps the existing refusal messages.

`turnCommand` gets creation, message and closed status from `@opencrane/conversations-history-summary`.
It also uses the shared auth `computer` summary for readiness, turn bindings,
start command keys and thread checks. It copies these facts and the position
in one `take`, before any access check. The conditional append names that position.
A repeat returns the first start binding without an append. A closed turn skips
its append. A start from another computer still writes its own start. A new write
checks the binding and id of the one event at the returned position; a missing or
different event gives `Turn binding conflict`.

PR #238 shipped the start-repeat skip and `turnCommand`'s `historyChecked` opt-in.
PR #246 moved that check onto `startCommandKeys` in the shared computer summary.
Model decisions now use that summary and their own chat summary too.

`test/conversations/summary/chat-summary.test.ts` uses real NATS to check warmed 500-event chats,
report and turn repeats, old journals, changed payloads, user posts between reports,
closed turns and missing or different events at an append's returned position.

Before the retained-fact budget was added, a local memory measurement used Node with `--expose-gc --max-old-space-size=256`.
A synthetic reader supplied all 64 cached chats with 3,000 events each: one creation,
500 messages, 500 closed turns and 1,999 reply chunks. Message and chunk rows carried
32,000-character text. After collection, the summaries retained 13,240,040 bytes
(12.6 MiB); total JavaScript heap use was 27,932,112 bytes (26.6 MiB). This measures
summary storage, not the complete server running on a live silo.

## Computer state in chat replies

Chat feed reads use the `computers` projection for state, the last loss time and the
recovered marker. They never read lifecycle history. Existing installations need a
computers rebuild before serving these routes. Assistant kind is joined into the list
query. `test/conversations/messages/chat-http.test.ts` checks the response fields, cold resume and lost list status.

The recovered marker describes the computer. The browser shows the lost-request notice
only if this chat's last agent turn is lost or failed and ended at or after the last
computer loss. A later completed turn removes that notice.

Report positions grow with every stored reply because repeats must find and check
their saved event. The chat summary now has a 32 MiB estimated memory budget as
well as the 64-chat count limit. Compact report positions count separately from
messages and closed turns. Larger active sets can still cause rebuilds (#256).
Issue #253 concerns the whole-log `reportPosition` read for old journals and
reconnection; it does not reduce this summary's storage.

## Turn admission read growth

`test/conversations/turns/admission/turn-admission-cost.test.ts` measures `recordReport` for the start,
`turnCommand`, `credentials.turn` and `BudgetActor.reserve` together. It uses real
NATS, one personal assistant, and 10, 100 and 500 earlier turns. It checks both
new chats and a chat seeded with 500 events. Fixture events use conditional
appends with `historyChecked`; warm-up and fixture reads are outside measurement.
Reports send `previousSequence`, so the old-journal whole-log read is excluded.
Each measured admission rejects whole-stream reads and checks that rows at 500
are no more than rows at 10 plus two. Times are logged, with no timing assertion.

`test/computers/computer-turns.test.ts` covers warm starts, closes and repeats after 500
turns, unchanged refusal messages, first bindings, newest execution modes and
missing or different read-back events. It also injects suspension during admission
to prove the append still uses the position read with the facts.

## Tool call feed records

The strict report parser accepts `agent.tool_call_started` and
`agent.tool_call_finished`. Both require conversation id, turn id, call id,
server id and tool name. Finished reports require completed/failed status and
allow a non-negative integer `durationMs`. Unknown fields are refused. Each
report uses the existing conditional append and computer sequence digest; an
identical replay is a duplicate and changed bytes are refused. Reports grant
no access and carry no arguments, results or error text.

Tests: `test/conversations/bridge/reports/tool-reports.test.ts` checks valid provider punctuation, repeated
reports, invalid fields and forged assistant/conversation/turn references. A
refused report leaves the event log unchanged. The approvals GET regression in
`test/conversations/access/permissions/chat-access-regression.test.ts` adds each tool event during its access
check. It expects 200 and returns 503 if that type leaves `outputReportTypes`.
`test/conversations/bridge/pressure/bridge-channel.test.ts` checks that the computer skips invalid tool fields
and keeps sending later reports through its open socket.

## Retained chat summary budget

Server keeps up to 64 chat summaries within a shared estimate of 32 MiB.
The [size calculation](../../libs/conversations/history/summary/src/chat-summary-size.logic.ts)
counts 256 bytes for a message, 128 for a closed turn id, 256 for a Computer
report tracker and 64 for a report position. It also counts the first
position of every event id so a later command cannot reuse that id.
An event position costs 64 bytes plus twice the id length, with a minimum
of 256 bytes for creation, posted messages and stop requests. The summary
updates these counts as events arrive. The separate 48 MiB estimate for
Computer state brings the combined estimates to 80 MiB.

Older whole summaries are dropped and rebuilt on their next use. A summary larger
than the whole budget is dropped on its own, leaving other chats warm. Closed
turns, report repeats and thread ownership checks still use complete facts.
Reads in progress and caller copies are outside the retained-cache estimate.

[The long reply test](test/conversations/summary/chat-summary-memory.test.ts)
checks that 180,000 reports with short ids stay in memory. It also checks
that an oversized summary can still find its first report after a rebuild.

[The heap measurement](test/conversations/summary/chat-summary-memory.ts)
uses different data. It creates rows on demand with UUIDs for events,
requests, conversations and turns. A short message starts each turn.
Every reply has the requested number of 128-character chunks and one
additional completion report. With 600 turns and 300 chunks, each chat
has 180,600 reports. A 36-character UUID costs 136 bytes for its first
event position plus 64 for its report position. Together those reports
exceed 32 MiB even before counting messages. The repeat read therefore
starts at position 1 and the measurement includes rebuilding the summary.

Node runs the measurement with forced collection and a 256 MiB heap cap.
Retained bytes compare collected heap before and after releasing the store.
The script samples heap use every 100 positions and at the end of the build,
before the repeat read. Sampling can miss shorter peaks.

The following measurements predate the current estimate for event ids.
They describe the earlier workload with 32,000-character message placeholders.

| Shape | Retained cache bytes | Total heap bytes | Sampled peak heap bytes |
| --- | ---: | ---: | ---: |
| Two chats, 600 replies each, 300 chunks per reply | 15,073,288 | 30,393,552 | 47,563,336 |
| 64 chats, 500 turns each, three chunks and a close per turn | 12,993,752 | 28,571,056 | 49,147,824 |

Use the current command to measure the present workload. Check
`lastReadFrom` before interpreting a small retained size as a saving.
A summary that Server discarded must be rebuilt on the next read.

```sh
nice -n 10 npm run measure:chat:memory -w apps/server -- 2 600 300
```

The arguments are chats, turns per chat and reply chunks per turn.

Rebuild cost for larger active working sets is tracked in #256. The remaining
approval history and polling reads are tracked in #254 and #255. Fresh-install
governed-work qualification remains tracked in #63.

## Member reads

Bound invitation acceptance copies `personalAssistant: provision|none` into
`member.joined`; an older invitation without a choice records `provision`.
The strict join request cannot override it. The join receipt proves membership,
not assistant creation or computer readiness. The assistant reaction runs later.
`test/people/invitations/member-joined.test.ts` covers choice, repeats and lost replies on real NATS.
Email-only acceptance records the account issuer and subject in the join event.

Email create/renew and original-command status follow the
[member API](../../docs/api/members.md#create-and-renew-email-invitations).
`test/people/invitations/invitations.test.ts` uses disposable NATS, PostgreSQL and OpenFGA for
current access, strict input, renewal, repeats, lost replies and slow history.
Email invitations have no account binding until the join route accepts them.

The [API contract](../../docs/api/members.md) defines member header/directory access and limits.
`test/conversations/realtime/realtime.test.ts` covers real HTTP, privacy, paging, counts and delayed socket access.
`test/people/invitations/accepting/first-member-reads.test.ts` reads immediately
after invitation acceptance, while the member table or permissions are still
catching up, and checks who can read each reply.
`test/people/invitations/invitations.test.ts` checks that a directory read after acceptance keeps the
joined row and invitation permission if the event position for counts is unavailable.
`test/people/invitations/issuing/invitation-history.test.ts` checks that the same
outage still requires a valid session, the matching organisation and silo, a known
caller, a manager role and active membership in OpenFGA.

The [invitation email API](../../docs/api/members.md#invitation-email) accepts an
Admin's email input after checking the signed-in session, Origin, organisation,
current membership events and OpenFGA. Its response makes no claim about the
invited person's account. Acceptance checks are described in the API contract.
`@opencrane/people` selects a member ID from the silo, issuer, subject and
admission number. The member-history limit is 10,000 events. `test/people/groups/groups.test.ts`
covers existing ids, removed admissions, conflicting identities, duplicate bindings
and both limits.

## Integration access reads (Part of #45)

[The access route](../../libs/admin/permissions/src/integrations/access-reads.ts) checks Owner/Admin membership
once for `GET /api/org/integrations/:serverId/access`. [Catalogue](../../libs/tools/catalogue/access/src/access-reads.ts)
then reads at most 100 latest grant facts from the shared member inventory.
Each row includes its name, direct/group/assistant source, saved event id, date,
sequence, saved grant/revoke state and IAM receipt progress. `expectedSequence`
is the server-grant stream position for a later command. Revoked facts remain
visible. Each row also returns `membershipStatus`: `joined`, `invited`, `departed`
or `unknown` for a person, and null for a group or assistant. It describes the
person's membership separately from the saved grant state. Departed people cannot
use tools. These are grant facts, not counts of people who can use a tool.

`complete` means the content tables are current and all grant facts fit within
100 rows. Otherwise `grantTotal` is null. IAM progress is separate; a missing
receipt remains `applying`. Missing or lagging content also remains `applying`.
An unavailable read returns a sanitised 503, never an empty successful result.

`GET /api/org/integrations/:serverId/access/candidates` reuses model-access
choices and names. Its strict query requires `kind=member|team|assistant`, accepts
`after` and `limit=1..100` (default 50), and returns the next id or null.
Choices are ordered by id within one silo. Member choices exclude departed people.
Group counts describe joined members; assistant choices describe saved creations.
Both routes return `no-store`; unknown and foreign servers return 404. Content
loading has its own ten-second event-read deadline and no write access check.
Reads neither append events nor probe, publish, connect or call tools.

Tests: `test/tools/integrations/integration-access-reads.test.ts` uses disposable NATS, PostgreSQL and
OpenFGA for paging, refusals, lag, overflow, slow reads and replay equality.
The departure case leaves Bob's grant in place and checks his separate departed
status before and after replay. Referenced events with the wrong silo, event type
or grantee return only 503 `unavailable`.
`libs/projections/models/access/test/tool-grant-references.test.ts` checks the database's 101-row
limit and silo selection through the exported reader with real PostgreSQL.
PARTIAL: `/facts`, the four-fact detail, actual Allowed for list UI and its consumers
remain deferred. Existing publication status and access/explanation stay separate;
installation, account connection, grants and assistant availability are not combined.
Fresh-install live qualification: NOT RUN. No web component or visual script is added.

## Model access reads

`GET /api/org/models/:modelId/access` and
`GET /api/org/models/:modelId/access/candidates` require a verified same-silo
Owner or Admin. Session role claims do not grant access. Both replies use
`cache-control: no-store`. [Access routes](../../libs/admin/permissions/src/models/access-routes.ts)
check current roles before parsing the model id or candidate query. A refused
member gets 403 even for invalid input. For an authorised reader, invalid input
returns 400. An unexpected lookup failure returns 503 without its details.

The access response uses the `modelAccessResponseSchema` from
`@opencrane/protocol`. It includes the model-grant stream position, current grant
facts, direct/group/assistant source labels and registry support. It returns at
most 100 grant rows and an exact `grantTotal`; the explanation section does not
repeat those rows. A personal assistant uses its owner's display name followed by
`personal assistant`. It reports
provider binding, enabled-model, key and verification facts as not available yet.
Configured assistant uses also remain not available yet until binding records
exist. It does not read provider secrets or conversation history.

Candidates require `kind=member|team|assistant`, accept `limit` from 1 to 100 and
use the last returned id as the optional `after` cursor. Member choices include
active members only. Group counts use current joined membership rows. Assistant
choices use assistant creation events and contain no private conversation data.
After checking access, Server captures the latest event position. Both lists use
[Models](../../libs/models/access/src/access-projection.ts) to show
whether the member, group and model access tables have all reached it. A missing
checkpoint counts as zero. Server checks access once before loading each list.

## Bound invitation checks

`POST /members/join` uses the [member API contract](../../docs/api/members.md#bound-invitation-acceptance).
It requires the exact organisation, verified ASCII session email, a sign-in within
60 minutes and current inviter role for a fresh join. Saved-command receipts stay
readable while the admission has not been removed. Removed admissions return
403 `access_removed`. Unavailable replies may follow a stored append.
The join store supplies `readStream`, `head` and `append` so the shared
`authorityFence` can check member and ownership events before the write.

The API contract's [Zitadel deployment requirements](../../docs/api/members.md#zitadel-deployment-requirements)
are required for acceptance: self-registration off; no external identity providers
that assert verified emails; only trusted admins may mark an email verified; and
`idTokenUserinfoAssertion=true` on the app. Emails are not unique in Zitadel.
The contract records the accepted window between the last inviter check and the
append, which is conditional only on the joining member stream.

The sign-in callback limits the complete session cookie header to 3,800 bytes.
Larger sessions return a clear 400 error and clear both cookies. Browser requests
receive plain text for this error. Invalid session data, including an email longer
than 320 characters, also fails sign-in before a session cookie is written.

## Approval signals from computers

The bridge advertises `approvalWaiting: true` in `resume`. Older computers ignore
this extra field. A new computer can treat its absence as no approval-signal
support, so it never sends an unknown message to an older server.
The [bridge](src/chat/approvals/bridge-approvals.ts) checks each hint with
[Tools](../../libs/tools/approvals/src/waiting.ts).
The bridge accepts a strict `approval_waiting` message before parsing stored reports.
It has a lower-case 64-hex `approvalId`, plus `conversationId` and `turnId` of
1–200 characters. A socket keeps at most 64 waiting approvals. Repeated messages
reuse the existing entry. A valid new signal beyond the limit receives
`outcome_unknown` at once, so the computer can fail its call. Invalid messages
and mismatched saved bindings are ignored. An empty request stream removes the
entry and returns `outcome_unknown`; it cannot become a valid request by retrying.
The saved request must name the link's assistant, the supplied approval id,
conversation and turn before `readApproval` can expire or cancel it.

The bridge polls each waiting entry independently, with a ten-second read limit.
It checks entry positions only after the overall event position changes, when
an expiry is due, or when a failed read is ready to retry. A newly received entry
gets its first check even if no event has arrived. It reads the approval again
when its approval, conversation or tool policy stream moves, and when the saved
expiry time arrives. Each failed entry retries after one second, then doubles
its delay up to 30 seconds. A successful check clears that delay. An
`approval_settled` message returns `approved`, `denied`, `expired`, `cancelled` or
`outcome_unknown`, then removes the entry. Socket messages are never stored and
never grant permission to send a tool call. The decision service checks each call.
A reconnect starts with an empty map; the computer must announce its waits again.

The server and computer can be deployed in either order. The computer advertises
`x-opencrane-approval-waiting: true` in its WebSocket upgrade response. This server
checks it on every new connection before offering Ask tools with a review. An
older computer receives Allow tools only. A new computer sends `approval_waiting`
only after this server advertises its own support in `resume`. An older server
without that marker receives no approval signals.

Tests: `test/conversations/turns/tools/bridge-approvals.test.ts` uses real NATS and a real socket for the
message route. It covers request bindings, saved states, reconnects, duplicate
messages, changed conversations and policies, expiry, failed reads, back-off,
empty requests, visible capacity refusal and quiet polling.
`test/conversations/bridge/replay/approval-wake.test.ts` also sends signals through `watchBridges`. A decision
reaches only the waiting computer. A blocked approval read leaves another
conversation's reports and next turn free to continue.

Local guard checks on 8 October 2026: PASS. The inert handler failed all 17
initial tests before implementation. Sixteen separate mutations then failed
their owning tests: the four saved request bindings, approval-id format, duplicate
registration, duplicate reads, capacity, closed sockets, changed conversation and
approval positions, quiet-read caching, expiry, saved state, strict message fields
and the socket message route. Each mutation was restored before final checks.

Review fixes on 9 October 2026: the focused approval tests failed in six cases
before the implementation changed. The tests were committed first. Removing the
approval poll from `watchBridges` made its new socket test time out; the poll was
restored. [Check record](../../docs/process/approval-watcher-review-fixes.md).

## Model grant changes

Provider GET replies advertise `grantsAvailable: true` with `reason: "model_access_routes"`.
Provider list/detail, model grant and candidate GETs check current Owner/Admin access
once with `readActiveMember`. They do not start the two-second write check or watch
provider activity. Slow database reads and saved verification results cannot refuse
an already authorised read. Writes retain their existing access checks.

`POST /api/org/models/:modelId/access` accepts only `{commandId, expectedSequence,
action: "grant" | "revoke", granteeKind, granteeId}` in at most 2 KiB. It requires
an organisation session, exact Origin and current Owner/Admin events plus OpenFGA.
Targets for grants must exist in this silo; people must be active members. Revokes
can remove a departed person's grant. Grants require an active registry model;
retired models stay revocable and unknown model ids are refused. A grant changes
neither provider selection nor paying-group membership. The browser editor uses these routes for one-row grant and remove saves.

POST and status GET check current Owner/Admin access before reading grant history.
History has a ten-second limit before the two-second check on caller and ownership.
Person and assistant targets are checked for changes separately. Team grants read
only the creation event before the check and do not watch membership activity.
An empty team revoke reads assistant selections before that check, with a ten-second
limit, to find a selected starting grant that has not been saved yet.
One conditional append uses `historyChecked` and the original access deadline.
A saved `appended` receipt names the original command, event and position.
Identical repeats return it; changed payloads or stale positions give 409 `refused`
without a new event. Empty revokes return `no_effect`, except an unseeded starting
grant revoke, which is saved so the worker cannot restore it. The full rules and
409 target reasons are in the [model grant API](../../docs/api/providers.md#changing-model-grants).
Invalid or unauthorised requests give 400/401/403 `refused`.
503 `unavailable` means checks failed before append; 503 `unknown` means append
or its reply is uncertain. Recovery uses only
`GET /api/org/models/:modelId/access/changes/:commandId`, with current authority.
It returns the original receipt, currentSequence and separate content/IAM
`current` or `applying` states. 404 `unknown` does not prove absence while a POST
may still be running. Every reply uses `cache-control: no-store`.

[Admin](../../libs/admin/requests/README.robot.md) checks session, silo, Origin
and current member identity for all ten [settings routes](../../libs/admin/permissions/src/models/access-routes.ts).
Its grant responses use the same
[error classes](../../libs/models/access/src/access-change-errors.ts)
for model and tool grants. A target conflict returns 409.
An uncertain change returns 503. The caller can check the original command reference.

## Remote tool grant changes

`POST /api/org/integrations/:serverId/access/changes` accepts the same strict 2 KiB
body as model grant changes: `{commandId, expectedSequence, action, granteeKind, granteeId}`.
Action is `grant` or `revoke`; kind is `member`, `team` or `assistant`.
It uses the existing model-access route dependencies and session/Origin checks.
Current Owner/Admin events and applied IAM receipts are required. It saves one typed
`grant.given` or `grant.revoked` on `grantStream('mcp_server', serverId)`.
No new event, IAM writer or projection worker is added.

Only [the route](../../libs/admin/permissions/src/integrations/access-changes.ts) imports
`@opencrane/tools-catalogue-access/access-changes`. It checks the administrator
before reading grant history. [Tools](../../libs/tools/catalogue/access/src/access-changes.ts)
checks the tool and recipient first, then the route starts the short permission
check. Tools uses the same deadline for the append and the saved receipt.

Grant targets must exist in this silo. Removed people and disabled assistants cannot
receive grants. Groups have no inactive state. Unknown, foreign, rejected or unpublished
servers refuse new grants; registered drafts can receive grants without publishing tools.
Revokes remain possible for inactive targets and servers. They save a revocation even
when no earlier grant is recorded. Kindless historical revocations remain readable.
Server, target and grant histories load before the two-second write check. Groups read
only their creation event; changes to group membership cannot block a grant save.
Person, assistant and server positions are checked again before the single append.

The reply names the original serverId, commandId, changeId, operation and sequence.
Identical repeats recover that receipt; changed actors, payloads and expected positions
return 409. Append uncertainty returns 503 `unknown`; no automatic append retry occurs.
`GET /api/org/integrations/:serverId/access/changes/:commandId` checks admin access once
and returns that receipt, currentSequence and separate content/IAM `current` or `applying`.
Content means the members worker has recorded this event in its generic inventory;
the model-only checkpoint is never used. Failed reads return 503; missing history is
404 `unknown`, which never proves a retry safe. Replies use `cache-control: no-store`.

`test/tools/integrations/integration-access.test.ts` uses disposable NATS, PostgreSQL and OpenFGA.
It checks admin access before grant history is read, after target preparation and on
repeated commands. Caller demotion during the final position checks saves no grant.
Separate receipt cases change only the silo, principal kind or principal id.
This is the first part of #45 row 7: HTTP commands, original receipts and inventory replay.
The real gateway intersection/revocation matrix remains NOT RUN for this part.
Bounded access/candidate reads and screens follow in row 8; #105 owns group editing.
Fresh-install qualification is NOT RUN.

## Invitation review fixes

New email invitations use caller-generated UUID v4 member ids. Renewals locate
candidates by email in the members projection and check each candidate's events.
The lookup stops at 100 candidates; each stream read stops at 10,000 events.
The route never scans `member-*`. The members projection is required for POST.
Stored data failures return 503, while invalid request bodies return 400.
A changed watched stream returns the caller's saved command result, an access
refusal if their admin access ended, or 409 `concurrent_change`.
The optional invitation clock sets session checks, event time and seven-day expiry.
Tests cover its exact expiry boundary and acceptance of a route-created invitation.
Acceptance refuses active identities itself, including joins after
the candidate read and delayed member projections.

Email-only acceptance requires the members projection through `DATABASE_URL`.
It reads up to 100 candidate ids by issuer and subject with their checkpoint in
one query. It includes member events after that checkpoint and verifies each
candidate from its own stream. It refuses incomplete reads, more than 10,000
unapplied events or more than 10,000 events in one candidate stream. Its event reads
have a ten-second deadline and finish before the two-second access check.
Older unrelated member history does not count towards these limits.
It keeps the invitation’s member id and records issuer and subject on `member.joined`.
After the account read, acceptance checks that the invitation stream still has
the position read at the start. This check finishes before the two-second access
check. A renewal returns 409 `unknown_invitation`; another unexplained change
returns 409 `concurrent_change`. No join uses the old role or assistant choice.
The final check confirms the member position has not moved, and the conditional
append uses that position across `member-*`. Concurrent accepts on different
invitations cannot admit the same account twice. Other member changes also require
a retry with the same command. The projection can rebuild the account binding.
Bound acceptance needs no database and retains its own member-stream append.
See the [email acceptance contract](../../docs/api/members.md#email-only-invitation-acceptance).
`test/people/invitations/invitations.test.ts` covers renewal before and after the account position
is read, during the access check and just before append. Each case checks the
saved events and the renewed role in PostgreSQL.
`test/identity/email-admission.test.ts` checks invalid checkpoints, candidate and history
limits, conflicting account bindings, bounded reads and events after the saved
member position. `test/people/invitations/member-joined.test.ts` also checks saved invitation ids,
missing databases, expired append deadlines and rejected join identity projection.

## Waiting tool calls

Turn lists now include reviewed, zero-cost Ask tools only when discovery carries a review.
Allow tools still fail if policy changes to Ask mid-turn.

Human group events are now valid stored records. Chat reads, lists and
subscriptions check saved participation and the caller’s latest join position.
Creation and participant commands for that mode are not exposed yet.

Provider binding POSTs use the existing organisation, exact Origin and current Owner/Admin checks with a 4,096-byte limit. GET reads checked provider and assistant histories and reports real default counts. It passes the read database to the bounded routine presence check. A caught-up empty routine projection reports absent; any recorded routine reports unsupported. Lag, failed reads, rebuilds and changing routine positions return 503 after current member and provider permission checks. Unrelated chat activity does not invalidate this read. See [the provider API](../../docs/api/providers.md).

Concurrent binding and configuration requests with the same command id return
one saved receipt and one 409 response. Both must finish their final access checks
before the test lets either append. `changes/:commandId` returns the saved operation
and its original event id. Configuration replies also read the saved event before
reporting success, so a binding cannot be mistaken for a saved model change.

## Conversation participation reads

Chat, approvals, files and desktop checks use `@opencrane/conversations-participation` for NATS joins.
Removal refuses access before OpenFGA applies it. Joins need their
applied receipt. Sockets watch member and participation streams, plus the actual team
for private team sessions. They keep polling during blocked content reads and drain
full pages before ready. History, titles and saved change status start at the latest join.
Legacy event positions come from `conversation_legacy_participation`, which contains
only old conversation-stream changes. The reader checks each saved record against NATS
once and retains the latest join or removal per person. Later reads fetch only newer
legacy references; modern participation never enters that query. Stop readers before
replay so retained facts cannot outlive replacement tables.
New `conversation.closed` events use `participation-<conversationId>`, alongside
participant changes. File and desktop checks read this small stream. They never
scan messages for a closing event. The closure summary retains a closed flag and
the last checked position for up to 256 conversations. A projected close is checked
against its exact NATS event before use. This also supports older closes recorded
on a conversation stream.

Upgrades stop old server writers and catch up the conversations worker before
starting the new server. `requireLegacyClosesProjected` compares the conversation
stream position with that worker's checkpoint once at startup. Startup refuses
when the worker is behind, so an older close cannot be missed. A fresh installation
with no conversations needs no checkpoint. This check is outside every desktop
lease. After startup, new closes are visible without waiting for the worker.
Restart readers after event-store restoration or table replacement. Retained
summaries must not survive either operation.

Approval decisions read history and the saved review before the two-second write
check. They carry the checked approval sequence and conversation position forward,
then check only later conversation changes and the current tool policy before append.
The approval append also uses the remaining write deadline. File commands load their history before checking participation.
The offline upgrade must finish with old workers stopped before readers restart.
Participant controls use separate commands. Real-service regression tests cover
removal, blocked delivery, re-joins, other access readers and 100,000 messages.
Conversation lists reuse checked member facts within the request and pass the checked
creation event to private-session checks. Each permission reply is followed by member and
participation position reads. A changed position reloads those facts before returning
content, so an old OpenFGA answer cannot hide a newly saved removal.
Fresh-install browser qualification remains NOT RUN.

Current readers can capture screenshots in open assistant sessions. A late participant can list and download screenshots saved after their
latest join. Older previews and downloads are refused, including after projection replay.
Private team sessions still refuse participant capture.

## Restricted recall assembly — P4-15 PR 4b, first part

`buildPrivateTurnRecallTools` is an internal assembly path with no live bridge caller.
It accepts the saved `TurnSummary`, a trusted turn grant and a private caller registry.
It requires an open, server-recorded restricted chat turn, without shared context.
The supplied requester, assistant and silo must match that record. The grant must
also match its requester, assistant, computer, conversation, turn and thread.
An absent or expired grant gets no offer.

The path reuses `privateCallers`, moved unchanged from the computer to `libs/models`.
Its `identify`, `permits` and `check` methods require a live registered caller for
the grant's turn, bound thread, computer generation and input generation. These
checks run before catalogue access and again after asynchronous assembly.
The caller registry and grant must come from trusted internal code, never a request
body. This prepares the assembly contract; it does not register a live private process.

Only this checked path calls the now-private `buildPersonalRecallTools`. It derives
the requester's person scope before reading the catalogue. Another person, group,
notes scope or silo gets no offer. Changing the requester and scope together cannot
replace the requester saved on the turn, even with a changed grant.

It reads only `memory`, requires connection `server` and the built-in server name
and version, and selects only one recall definition and policy. Both saved revisions
must match the exact definition served by `memory/mcp.ts`. The existing lossless JSON
parser accepts reordered object keys but refuses changed instructions, schema or
additional fields. Duplicate recall entries are refused. Other tools are omitted.
Published, credential-free, reviewed, zero-cent Allow policy and both MCP use grants
are still required. Ask is refused even with a saved approval review.

The helper reuses the existing 48 KiB tool and 120 KiB combined-frame limits and
ordinary entry construction. It does not load facts or grant permission to invoke
a tool. Gateway and backend checks remain necessary on every call. An unavailable
catalogue or access service still rejects the build. No new API or event field,
dependency, access stream or deadline is introduced.

`test/memory/tools/native/personal-recall-tools.test.ts` exercises this checked path without an
environment switch. `buildTurnTools`, the live bridge and `mayOfferTurnTools` keep
memory excluded. Native launch/loading, live proxy registration, person-only call enforcement,
volatile delivery and image qualification remain pending. This first part does not
prove a native recall reaches the governed backend. Memory admission stays disabled.
Own checks and the remaining wire tests are recorded in the
[receipt](../../docs/process/p4-15-pr4b/receipt.md).

## Governed memory recall

`POST /mcp/memory/server` serves stateless 2026-07-28 discovery, listing and scoped recall.
Only recall is advertised. The personal remember handler is described below.
Recall selects the requester's person scope, the bound assistant's notes, or its
owner group's scope. Another assistant or membership cannot add a scope. Notes
and group reads require the live assistant audience, current group membership
where applicable, and recorded requester/assistant operation grants. A grant to
the assistant's owner group can supply requester read rights after membership checks.
Discovery requires MCP access without requiring a personal memory read grant.
Private remember calls are refused even with plausible shared source references.
Shared-only execution remains unavailable, and native turns receive no memory tools.

Memory calls need `TOKEN_SIGNING_KEY_FILE` and an explicit internal route.
The startup environment no longer supplies that route; production wiring is pending.
`MEMORY_MCP_GENERATION` on the memory backend must match this generation. It has no default;
missing configuration refuses calls. Use a unique value for each backend process and route
to that exact process, never a Service alias shared by different instances. Replacement
processes need a new generation and route configuration. The backend also refuses contexts
issued before it started, so restarting cannot restore a captured context.
The server uses its existing token issuer's public keys and `MEMORY_KEY_DIRECTORY` settings.
Deployment keeps the backend behind the gateway; unsigned direct requests are refused.

The [memory capability contract](../../libs/models/README.robot.md) explains signature,
scope, policy and current grant checks. Replies fit within 16 KiB.
The [Memory tool suite](test/memory/mcp/README.md) runs a real gateway, NATS, PostgreSQL and OpenFGA.
Its shared fixture renews gateway credentials before each test on the same live turn.
The turn token still lasts two minutes. Long test runs must reach the intended memory
check rather than fail earlier because a previous test's token has expired.
The successful fixture records a `restricted` execution mode. A legacy start without
a mode is refused, as is `memory_free`. Both the requester and assistant need
recorded grants of the right identity kind and current OpenFGA permission.
The fixture warms service clients. Fresh-install journeys and backend network
isolation remain NOT RUN. Every memory request uses the shared one-use dispatch pass.
A Block or hold saved before admission refuses forwarding. The signed context binds that
pass, the backend generation and the reviewed catalogue; the backend refuses reuse.
Concurrent admission records do not change tool policy or refuse another memory call.
The startup regression expects three shared admissions: discovery, listing and recall.
Its former zero-admission expectation described the removed bypass.

## Repeating a provider-bound turn

Turn start/close records can retain `providerId`, `bindingSequence` and `model`.
`turnCommand` keeps the first start's choice on repeat and closure. The bridge
uses that saved model when issuing another pass. Legacy records keep task-table
selection. Admission does not yet select a saved assistant or default binding.

`test/conversations/bridge/replay/admission.test.ts` checks a bound turn through real NATS, a WebSocket
connection and the signer. The start acknowledgement contains a signed pass with
the saved provider, binding position and model. Reconnecting and repeating the
report after another binding is saved returns the same choice. The test verifies
the signature and claims; it makes no paid call.

## Human group creation and sends

Members can review their own groups and create a chat with a fixed audience,
even without a personal assistant. The [group API](../../docs/api/group-chats.md)
owns the request shapes, limits, retry rules and refusal responses. Group sends
use the existing message route. Commands load an incremental history summary
before the two-second access check and point-read saved replies.
`test/conversations/direct/groups.test.ts` uses real NATS, PostgreSQL and OpenFGA to
check group picker access, changed snapshots and lost replies.
It checks the same generic refusal for unknown, foreign and removed participant ids.
Separate cases check changed audiences, changed positions, departed members without
a group association, and group changes before and during the write check. Each
refusal leaves the conversation stream empty. `test/conversations/direct/direct-chat-http.test.ts` also
checks that direct and group messages start no work for an assistant.
Participant controls use separate commands. Fresh-install qualification remains NOT RUN.

## Delivering the admitted model to computers

Start acknowledgements include `model` alongside the signed turn pass. Both use
one choice from the saved start, or the task table for legacy starts. Repeating a
start after a binding moves or pauses keeps its original model and provider claims.

`test/conversations/bridge/replay/admission.test.ts` checks the server and computer bridge together through
real NATS and WebSocket connections. Both memory-free and restricted runners pass
`gpt-6-luna` to the Codex `turn/start` boundary when the saved start selects it.
Renewal after a recorded pause keeps that choice and does not start Codex again.
The test verifies signed claims. It uses a recording Codex driver, not a live Codex
process or paid provider.

This is the computer-delivery slice of P4-22 row 4. Migration commands and safe switch-on remain for a later change. Managed calls and retirement stay unavailable. Existing deployments
keep the deployment-key path; bound tokens still refuse before reserving money.

## Human group participant commands

The [group participant API](../../docs/api/direct-chats.md#group-participants) defines
reads, creator edits, self-leave, stale positions, limits and saved retries. Commands
load access, close and command histories before their two-second write check, then
conditionally append once to `participation-<id>`. Saved command positions use
`readStreamSummary`; retry payloads are checked with `readEvent`. Group creation,
participant controls and group sends use separate routes.
`test/conversations/access/permissions/participants.test.ts` covers the commands with real NATS, PostgreSQL
and OpenFGA, alongside socket, history, file, desktop and approval refusals.
The test for the last participant slot holds two additions after their final access
checks, immediately before the real append. It checks one saved event, one HTTP 409,
exactly 97 current participants and no event from a later stale edit.
The removed-author test keeps OpenFGA permission unchanged after removal. It checks
that the request returns 403 and saves no message. A successful group send followed
by removal is NOT RUN until the group send routes are integrated.

The [participant command receipt](../../docs/process/p4-5-pr4-evidence.md) records checks
and the remaining live qualification.

## Changing member roles

Owners and admins can change member and admin roles. Each change checks current
access and records an appointment receipt. An owner stays an owner when another
person's role changes. An owner can step down only while another active owner remains.
See the [role contract](../../docs/api/members.md#change-a-member-or-admin-role).
Role status requires the competing appointment's confirmation receipt in either saved order.
The content checkpoint must also cover both changes. A role receipt alone cannot report
IAM as current while that appointment is still waiting to be applied.

New owners need `member.ownership_confirmed`: see the [ownership contract](../../docs/api/ownership.md).

Role changes and team turn starts load the caller’s membership history before
starting the two-second write check. The check compares the member and ownership
positions from that read, then checks current permissions. Role changes also
watch the target member; team turns watch their assistant and actual groups.
Neither operation reads or watches former successors’ member streams.

`test/people/ownership/ownership-access.test.ts` changes a former successor’s ordinary role during
each operation’s write check. It also makes ownership-history reads take longer
than two seconds and checks that each operation still saves its event.
`tests/integration/models/ownership/test/ownership-confirmation.test.ts` records removal after the final
confirmation check but before append. The conditional append refuses confirmation.
It also refuses absent requests and mismatched successors or appointing owners.
Fresh-install qualification remains NOT RUN.

## Recorded tool failures and approval actions

The [approval API](../../docs/api/approvals.md) explains tool failure records and approval actions.
The approvals GET includes the saved `turnId` on each card. The browser uses it to
hide decisions for budget-stopped work, even if a delayed card still says requested.

The [member API](../../docs/api/members.md#invitation-command-status-and-refusal-history)
records saved invitation results and safe refusal history.

Invitation status routes require the original human caller. The legacy route keeps
its receipt shape and returns 404 for another admin's command. Audit routes set
`Cache-Control: no-store` before handling success, refusal and errors.

`test/people/invitations/issuing/invitation-history.test.ts` covers permission
denial and outages, unapplied access changes, removal during an audit read,
reads without writes, refusal recovery limits, daily join refusal limits and
safe HTTP history after replay.
`test/people/members/member-refusals.test.ts` checks refusal fields, invalid history, the
10,000-record limit and real NATS read deadlines. Set `PG_TEST_URL` to a
PostgreSQL service that allows disposable databases for the route tests.

Refusal status reads compare a SHA-256 digest of the requested command id with
`originalCommandDigest`. Refusal events never store the raw id. Invitation events
and status replies retain their existing command ids. The event security checks
reject raw command-reference fields without adding a field-name exception.

Audit routes call `isOrganisationSession` with `extraIdentities: []`. Both history
routes require the configured organisation even when development sign-in allows
a named outsider. The source guard continues to cover `audit/routes.ts`.

Ownership refusal tests allow exactly one `member.command_refused` audit event.
They still require unchanged member and ownership stream positions, unchanged
effective roles and an unchanged membership outcome after projection. The pending
Owner-role invitation remains invited; the active owner remains an owner.
The acceptance test keeps invitation expiry ahead of the real clock so it can check
the `ownership_stream_required` refusal, rather than an expired invitation.

## Member access and departure reads

The Owner/Admin GETs `/api/members/:memberId/access` and `/api/members/:memberId/departure`
check events and OpenFGA once. Inventory preparation stops after ten seconds or 10,000 records.
The members projection indexes the exact streams for groups, assistants, grants,
computers and unsupported routine/connection history. Grant and group inventory
loading reads exact streams. Category positions check index freshness and prevent new links
from being missed. Reviews include at most 100 recorded groups and 500 distinct
expanded people; overflow adds `inventory_limits` and keeps removal disabled.
Missing or behind index data adds `inventory_index`. Rebuild members on upgrade.
The existing 20/50 browsing and 100 candidate limits are unchanged.
Checked inventory event positions, computer rows, history totals and positions in
the target's retained rows form the review revision. Processing receipts show that
both table workers have processed the latest reviewed events on exact streams. The inventory
compares positions in the target's computer and history rows before and after the
SQL reads. Messages and table updates for another member do not change these positions.
The index also keeps the latest creation and participation changes for the target.
Their conversation-worker receipts are required even when the displayed history
is empty. No review reads the global tail. The index counts all saved stream names
and records the participation-category position. These small saved values are
compared with NATS metadata to detect history not yet indexed. Known streams can
keep receiving messages and read receipts without changing these values.

Outside the write access check, one new unindexed conversation may be checked by
reading its latest event and its first event only. Creation requires an empty
conversation stream. If the first event excludes the target, that single new
stream cannot add their history. More unindexed streams, an unknown stream of
another kind, or pending participation changes make the review incomplete.
The final removal check disables this extra read. It checks only saved metadata,
category positions, target rows and indexed receipts within the access deadline.
Behind tables and unsupported ownership, routines or connections block completion.
Supported grant resources are `model`, `mcp_server`, `mcp_tool`, `shared_desktop`,
`memory_read` and `memory_write`. Welcome completion gives the member and their
personal assistant `memory_read` grants. Reviews include these grants with the
same OpenFGA `use` checks and event receipts as tool grants. Unknown resource types
keep the review incomplete with `unsupported_grants`; retry cannot change their type.
The latest grant changes include revocations for each member, group or assistant.
The latest group removals are kept even when no access rows remain. Both reads
stay incomplete until OpenFGA receipts confirm these changes were applied.
Shared-assistant selection checks the group membership and its receipt independently
of resource grants, as well as the assistant creation receipt. A missing membership
receipt reports unavailable selection rather than denied access.
Failed reads return 503. Only counts and dates leave conversation tables.
Tool, publication and connection readiness stay unavailable. A complete departure
review enables removal for an active non-owner.
`test/people/inventory/member-inventory.test.ts` uses real services. Fresh-install qualification: NOT RUN.

## Governed personal remember (P4-12 PR 3c)

`remember` uses the human command path with an agent principal bound to the requester.
Its command id is separate from human command ids. Retries return the original receipt;
changed input conflicts. Recovery checks the recorded principal kind, including after a
saved append loses its reply. The event links the conversation, turn and decision request.

A recall page includes `recallProof`, a signed list of returned fact ids and revisions.
It binds the silo, requester, assistant, computer generation, conversation, turn, thread,
content class, selected scope and saved `inputGeneration`. It contains no fact text
and needs no saved permit table.
Proof bytes count towards the 16 KiB reply limit. Page-limit placeholders are excluded.
Remember requires this proof, complete same-scope `dependsOn`, and empty `sources`.
A checked empty Recall allows the first fact with empty dependencies. A non-empty
loaded set still requires every reference.
The proof's references must belong to `dependsOn`. The dependencies must equal the whole
saved loaded set, in any order, with no duplicates. Earlier recall pages remain required.
The command checks current key status, expiry and all historical dependencies before using text.
The backend accepts complete person-scope lineage. Any loaded group or assistant-notes
reference refuses the write, for personal and team assistants. Remember stays omitted
from discovery, and native admission stays disabled.
`test/memory/recall/memory-recall-proof.test.ts` checks signatures, identity and input generation.
The MCP tests check complete lineage, stale facts, terminal evidence, races and replay.
Proof errors stay internal; the endpoint response does not include them. The MCP fixture renews
its two-minute turn token before each test so slow runs do not use expired credentials.
An agent cannot claim a human statement. This proof checks references, not whether the
model's wording follows logically from them.

The final append rechecks the original capability deadline, live turn and watched grants.
Every agent write to group or assistant-notes scope returns `agent_person_scope_only`,
even with valid shared recall references and write grants. The command also refuses
another person's scope. Claimed `shared_only` contexts remain refused. Server-recorded
shared-only execution, its input isolation and shared agent writes are deferred to a later PR
after #94. Native turns still
receive no memory tools. Fresh-install qualification and backend network isolation are NOT RUN.

Source evidence for the 10 October 2026 rework is recorded in the
[rework receipt](../../docs/process/p4-12-pr3c-rework.md). The seven-file memory set
passed 271 tests twice with `PG_TEST_URL` set. After the lint corrections, the final
changed memory files passed 99 tests twice. Web tests passed 589 tests, and the existing
chat fixture produced 24 captures. The receipt records source checks, initial failures
and the remaining live qualification. No full root suite ran.

## Shared child records

The participation reader recognises shared-child initial joins and returns a separate
`historyPosition` from child creation. `joinPosition` and `joinEventId` remain authority facts.
Effective inherited access and participant commands are described below.
Inherited access checks the saved parent joins. Internal child creation is available;
public child commands remain later work.
`test/conversations/shared/shared-child.test.ts` checks real NATS/PostgreSQL/OpenFGA replay and delayed creation.

## Private turn memory preview

`GET /api/memory/turns/:conversationId/:turnId` returns a bounded preview for a saved private turn. It does not issue a token, record loaded facts or send text to a computer. It returns at most 32 references and 16,384 UTF-8 bytes. Each category reads at most 33 candidates. The shared `memoryReferences` check validates each fact and all its supporting facts before decryption and again before release. Expired, erased, superseded or unchecked references are omitted. The server checks access again without reading chat history. Denied scopes have no ids, counts or omission flags. Missing turn ownership returns 404; service, permission, content or projection uncertainty returns 503. All responses use `Cache-Control: no-store`. Fresh-install qualification is NOT RUN.

## Immediate access invalidation

Desktop, queued computer work and personal turn checks use `chatMembership`.
It starts inactive, activates only on join or owner bootstrap, and ends membership
on removal. An invitation or role change after removal does not activate it.
The reader checks the silo and member id and retains current membership and its
checked position. Computer-register reads use `readActiveMember` with the admin
role. They also require the current member event and its applied permission receipt.

A first personal start and every repeated start check the requester before the
lifecycle append or returned binding. Repeated starts use `requireTurnMember` and
check only the requester's member stream after reading conversation history.
They keep the saved payer, provider and model without selecting them again.
Shared admission retains its member and group
checks. The bridge reads private history outside the two-second access check, then
checks membership before minting the turn token and confirms the member position
again before releasing the token or history. Queued message/tool frames check
membership after building the tool list and before sending. File delivery checks
`ownConversation` before sending bytes; `fileCommand` checks again before saving
the acknowledgement. Terminal reports can still record the outcome of earlier work.

The desktop viewer reads the member and participation streams, the chat creation
record and the computer status within its 1,200 ms access check. Chat activity
does not invalidate a lease. A confirmed refusal stops the check while other
reads are still waiting.

The [entry-point record](../../docs/process/p4-3-row7-access.md) lists the routes,
event checks, failing-first results and remaining live qualification.
This change adds no member removal route or dependency.

## Reviewed member removal

The [removal contract](../../docs/api/members.md#reviewed-member-removal) covers
review conflicts, receipts and delayed table and permission updates.
The status GET adds cleanup from the member audit stream before checking current
admin access. The read has its own two-second deadline and 10,000-row limit.
Without a completion, reviewed removals stay applying for 15 minutes from the saved
removal time, then become unknown. Legacy removals and failed or unsafe reads are
unknown. The first valid matching completion supplies its own time and sections,
even after that bound. POST receipts and exact retries stay unchanged.
Refusal history validates every row's silo and subject, counts all audit types and
parses only refusals. Refusal appends use the last sequence across all audit types.
The removal and refusal tests cover time bounds, failed audit reads, current access,
duplicate completions, separate admissions and unchanged status after member replay.
Removal compares the reviewed revision, then checks the inventory category positions
again before append. These checks remain separate from the small member and ownership
streams that decide access. The conditional append checks the target member position;
ordinary removal does not use the event store's migration-only global condition.
The inventory check and target append are separate operations. Only changes on the
target member stream are ordered atomically against removal.
`test/people/members/member-removal.test.ts` covers refusals, lost replies, ownership races and replay.
It also projects another member's message between the computer and history SQL reads.
Removal succeeds with the same reviewed revision. A target computer or history change
between those reads refuses removal, including when the target's history is still
waiting to be projected. The final check reads only events saved after the inventory
finished. It refuses a new target history event even before that event is projected.
The tests also refuse a late target role change and a changed inventory category.
The socket and desktop tests remove through HTTP with slow content reads.
`test/tools/access/removal-gateway.test.ts` covers gateway refusal with existing and fresh credentials
while IAM is delayed.
Fresh-install qualification and browser canvas clearing remain NOT RUN.

## Hosted startup credential review

Only the install worker calls `@opencrane/tools-credentials-startup/review`.
It supplies the single saved registration before creating any discovery identity.
Tools checks the optional `credentialContract` and records `mcp.server_rejected` for lasting,
environment-only or raw-bearer requirements (`lasting_startup_secret_required`),
or missing or incompatible evidence (`startup_contract_unverified`). The status read
makes the same check before offering Needs input. It never suggests Connect for
these refusals. Compatible contracts show `pending_review` without a process,
credential release, discovery request or normal call. Hosted per-call contracts
remain for the separate hosted installer. Existing reviewed per-call connections,
including memory records without startup evidence, keep their inventory and calls.
Older hosted registrations without evidence are still refused before discovery.
New credential-free installation requests follow the checking rule documented below.

The [accepted design](../../docs/specs/phase-3/p3-10-startup-mcps.md) defines the later
qualification, delivery and lifecycle work. Contract fields are review inputs, not
proof that expiry, renewal or persistence checks passed. No qualification is claimed.
`test/tools/catalogue/installation/startup-mcp.test.ts` uses real NATS for saved refusals and forged publication
claims. The projection test checks startup and per-call policies through PostgreSQL updates
and catalogue replay. `test/memory/startup/memory-startup.test.ts` checks completed memory review
and a real gateway/backend recall with both older and declared per-call contracts,
alongside refusal of a lasting startup contract.
Existing remote discovery tests remain regressions. Fresh-install startup
qualification and framed refusal screens are NOT RUN.

## Provider choices at new-turn admission

After `provider.managed_calls_enabled`, a new turn selects the assistant's own
`chat_turn` binding or the silo default. An own pause takes precedence over the
default. Missing choices and pauses record a failed turn admission. Started turns
keep their original provider, binding position and model on replay and closure.
The bridge signs and returns that recorded model through its existing path.
Provider history is read with its own ten-second deadline before payer access is
checked. The final check refuses a mode change before saving a legacy start.
The personal payer and switch-on state come from one incremental budget summary.
The final mode check reuses it and reads only later rows. The existing 500-event
personal-payer test still requires at most two new rows after two budget changes.
There is no switch-on route in this slice. Safe migration must first stop new legacy
admissions and drain running legacy turns. Managed dispatch remains refused until
its gateway and provider checks are built.

## Provider drain routes

The drain GET and POST routes reuse provider session, Origin and error handling.
Their contract is in [the models details](../../libs/models/README.robot.md#recorded-draining-before-managed-calls).
Turn admission refuses an active drain before selecting a new turn's path and
checks it again before saving the start. Replayed starts and final reports keep the
saved turn. `test/models/providers/provider-drain.test.ts` checks receipts, retry, cancellation,
replay, stale inputs and refused callers using real NATS, PostgreSQL and OpenFGA.
`test/models/admission/provider-turn-admission.test.ts` checks admission and a drain saved during
the final budget check. This check shares the personal payer's incremental summary.
The models provider contract test checks repeated gateway calls and settlement
during drain. Production switch-on is still unavailable.

## Shared budget summary restack checks

Date: 10 October 2026. Source: `eac1150b`.
Rebased only this branch's nine commits from `238bf58e` onto the corrected
provider-admission branch at `b54308cf`. The rebase finished. The provider
summary keeps both the shared budget fold and the existing drain logic.
The race test names now describe the final budget check and separately prove
that the drain was saved during that check. The refused start remains refused.

Environment: Linux, Node 22.23.3, local worktree, disposable NATS and OpenFGA,
recording gateway and PostgreSQL at `127.0.0.1:55432`; not a fresh install.
PASS: one run of all three changed test files plus the unchanged personal-payer
regression, four files and 50 tests in 85.87 seconds. Tests set the documented
test-only `PG_TEST_URL`, use `nice -n 10` and one worker. PASS: root lint,
typecheck, check:events (107 types), Knip and changelog validation. Root lint
includes Knip and `npm run lint:changelog`; it reports 15 existing warnings
and no errors. Both authority files remain unchanged from main.

Logs: `/tmp/p4-22-pr4d-budget-tests.log`, `/tmp/p4-22-pr4d-budget-lint.log`,
`/tmp/p4-22-pr4d-budget-typecheck.log`, `/tmp/p4-22-pr4d-budget-events.log`
and `/tmp/p4-22-pr4d-budget-restack.diff`.
NOT RUN: full root suite, paid calls and fresh-install managed-provider qualification.
The switch-on command and managed gateway remain unfinished.

## Organisation web domains

The existing `modelAccess` options supply silo, session identity, event store and
permissions. `GET /api/org/egress/domains` and `POST /api/org/egress/domains` require
Owner/Admin access. Both use `no-store` and writes also require the browser origin.
The [route](../../libs/admin/permissions/src/egress/domains.ts) calls [Destinations](../../libs/computers/destinations/README.robot.md)
to check current admin access and read or change the list.
The read returns `domains` and `sequence`. No saved setting means an empty list.
The write accepts `domains`, `expectedSequence` and `commandId`, then conditionally
appends one `egress.domains_set` on `egress-policy-<silo>`. It accepts up to 100 exact
public domain names, normalised through the existing destination schema. Empty means
all domains. The response returns the saved domains and global sequence.
A repeated latest command with the same caller and fields returns the saved result.
Changed fields, concurrent saves and stale positions return 409. After an uncertain
reply, the screen reloads the current saved list before allowing another save.
The latest event determines policy; no table can become a second source of truth.
Older destination events remain readable for history, but their write routes are removed.

## Nightly memory bindings (P4-17 PR 1, first part)

`POST /api/memory/:scopeId/maintenance/binding` accepts `commandId`,
`expectedRevision` (zero before setup), `assistantId`, `payingGroupId`, `enabled`
and explicit `acceptedCapCents: 100`. The authenticated current member is the
consenting execution member. No caller-supplied member or admin impersonation is
accepted. Group scope requires its own group assistant. Notes require their own
assistant, its real audience, actsFor, and both current read and write permissions.
An enabled binding requires current payer membership and any assistant payer match.
Disabling still checks scope access, but can succeed after assistant or payer loss.

History is read before the two-second authority check. Only exact member,
assistant, audience, payer and grant streams decide access. Each command makes
one conditional append on the scope stream. Config revisions count binding changes;
content movement is a separate append conflict. An identical retry returns the
original receipt. Changed commands or stale revisions return 409. Lost append
replies return unknown; the original `/changes/:commandId` GET checks saved history.

`GET /api/memory/:scopeId/maintenance` checks scope read access once and requires
caught-up memory tables and an unchanged table generation. It returns the current
binding and `not_configured`, `disabled`, `clean`, `qualification_blocked` or
`preparing` after a saved root admission.
Dirty status includes `waitingCount` and the first 02:00 UTC after both now and
the binding save time. Clean status has `nextAt: null`. Dispatch is always disabled.
All responses use no-store. There is no run,
retry or scheduler endpoint. The nightly worker records blocked, missed and empty nights,
and the GET includes their bounded history as described below. A checked
personal night may allocate one 100-cent root; no call is reserved or sent.

`test/memory/maintenance/binding.test.ts` covers HTTP consent, scope/assistant/payer refusal, retries,
conflicts, status privacy and equal binding tables after offline replay without
external ports. Fresh-install qualification and independent review: NOT RUN.

## Budget stop

Owner/Admin budget reads and commands include saved stop reasons and known turns.
Rebuild budget projections on upgrade. The integration test checks PostgreSQL
replay and member refusal; dispatch and cancellation follow later.

## Budget refusal at turn admission

A zero ceiling can refuse a chat turn before the model gateway receives a call.
The failed `computer.turn_closed` keeps `budgetStopId`. The bridge records a
`decision.recorded` model denial with reason `budget_exhausted` before sending the
refused acknowledgement. Each command appends to one stream. The decision uses a
stable id and its own stream so reconnects cannot create another refusal, even
after NATS deduplication expires. Failed saves close the connection without an
acknowledgement. Before sending `resume`, the bridge reads saved budget closes
from the computer summary and records their decisions with the same stable ids.
This also works after a restricted computer restarts and replaces its unfinished
start with a failed report, or has no reports left to replay. Recovery uses the
original stop id even after the ceiling rises. It never admits or reserves money
for that turn. History loads outside access checks. The existing conversation
projection supplies the budget notice.

`test/conversations/bridge/replay/admission.test.ts` covers the refusal, no reservation, reconnects, a lost
save before or after append, and recovery after the ceiling rises.

`test/budgets/stops/budget-refusal-restart.test.ts` restarts the real restricted computer channel
after a decision save fails before append. It checks one decision, the authenticated
member feed and reload, a second restart, no reservation and no revived turn.

## Control intent and HTTP status

`@opencrane/computers-control/request` checks the latest accepted human request, its reviewed
id, the current generation and Pod, membership, participation, assistant rights
and applied desktop grants. `requestControl` records one `takeover.requested` with
one conditional append to the computer stream. A racing turn or intent cannot
both use the same checked position. Retries check current access and the original
request fields. Conflicting command ids return no saved success.

Chat history loads before the short write check. Later human messages and closure
are checked with a bounded tail read. Only small access streams enter that check.
Turn admission, new message delivery, credential issuance and decisions refuse pending
control. Explicit stops still reach the bridge. Reports and explicit approval denial
remain available. Viewer transport and its access leases are unchanged.
Upload delivery checks control before each object read, after the bytes are ready,
and after the sender reads delivery history, immediately before file transmission.
The watcher gets pending control from its existing computer snapshot. Every delivery
check reads the computer stream position again. An unchanged position reuses the
snapshot without reading any events. A changed position reloads history before
sending a new turn or file, including after tool preparation and delivery-history
reads. Direct bridge callers retain the shared control-summary check.
Intent saved during preparation holds that file and the remaining batch without
recording a delivery receipt. A file already being transmitted can finish.
`test/computers/control/bridge/bridge-control.test.ts` covers stops, both slow reads and remaining batch files
with saved events and a real socket. The approved old-token test checks refusal
without an outstanding approval blocking the call. The Bob test has no prior intent
and requires the requester refusal.
Approval decisions use `approvalActivity` to check turn and control changes without
reading unrelated spending history. The tests keep the exact allowed-stream assertion,
refuse intent saved during permission checks and allow decisions when budget history
cannot be read. Model and memory decisions keep their provider-mode checks.

GET `/api/conversations/:conversationId/takeover` loads chat and computer facts
within ten seconds, then checks read access once. It returns status, controlPosition,
serverTime, reason, scope, eligibleActions and a session/chat-bound csrf value.
Statuses include none, requested, pausing, paused, failed and unverified.
Only the requester receives commandId and their own affectedTurnIds in this chat.
Direct and group chats return not_applicable. Reads save nothing and touch no computer.
Access helpers reuse the loaded creation event, including repeat reads at its exact saved
position. Other conversation positions and close-inclusive reads are refused by this
creation-only reader. Later write checks read only new activity.

POST takes exactly commandId, requesterEventId and generation. Session, silo, Origin
and CSRF checks precede body validation and the request switch. Registration defaults
requestsEnabled to false; main.ts uses buildProductionServer, which forces it false. Tests enable it through
buildServer's takeoverRequestsEnabled option. Disabled requests return 503 because
saved intent would leave shared work paused until return and recovery are available.
CSRF tokens must be 64 lowercase hexadecimal characters. Their decoded bytes are
compared with timingSafeEqual before member lookup. Overlapping identical retries
keep the first saved event and position, including its original generated time.
Saved requests and identical retries return 202; changed requests return 409,
access refusals 403, malformed bodies 400 and unavailable dependencies 503.
All replies use no-store. No error mapping depends on message text.
The request parser accepts up to 8,192 bytes. If a dependency rejects with a value
other than an Error, keep the value as the internal cause. A text label or object
that resembles a refusal still receives only the standard 503 reply.

Enabled POSTs that pass authentication, validation and chat access save requester-only
and control-conflict refusals on `view-<commandId>`.
The [refusal handler](../../libs/computers/control/main/src/takeover-refusals.ts) stores only
attemptId, actorId, conversationId, inputDigest and the fixed reason. The digest binds the silo,
authenticated actor and all four validated request fields. Identical retries read the
saved record without appending, including after a restart. Changed bindings return 409.
Reusing an accepted command id cannot create a refusal that replaces its saved result.
Before recording a refusal, writeChatAccess rechecks membership and participation.
The same check watches the assistant, relevant teams and payer, and desktop grant.
Append and readback retain that checked deadline, including after an intent conflict.
Both append paths check the other outcome inside the conditional append. The event
store requires the global position from before that check, so only one outcome
can commit. Changed retry bindings still return 409.
The conversation history route lists the refusal for its authenticated requester;
rebuilding the audit table preserves the same conversation and requester links. A lost reply can recover
the committed record; missing or unreadable evidence returns 503. No refusal writes to
the computer stream. Authentication, Origin, CSRF, malformed input, chat-access and
globally disabled refusals create no audit event. GET remains read-only.

Part of #58. PR 1c records refused attempts; chat and realtime control status remain
separate follow-up work. Writer, lease,
renewal, return and recovery routes remain unavailable. The accepted
[design](../../docs/specs/phase-3/p3-17-take-control.md) owns that scope.
`test/computers/control/takeover-http.test.ts` covers HTTP guards, competing requests, private status,
retries, removal, restart and conversation reads outside access checks with real
NATS, PostgreSQL and OpenFGA. Fresh-install qualification: NOT RUN.

## Source check receipt — 10 October 2026

Source `4c8baa19`; Linux, Node 22.23.3 and disposable NATS, PostgreSQL, OpenFGA
and the pinned gateway. This was not a fresh silo.
PASS: clean `npm ci`, lint, workspace typecheck, check:events (107 types), Knip
and lint:changelog. Final server typecheck and focused lint also passed.
PASS: two five-file changed-test runs, each with 101 passes and one browser skip.
Both used `nice -n 10`, the supplied `PG_TEST_URL` and one Vitest worker.
The earlier nine-file run had 184 passes, one skip and one existing viewer timeout.
That viewer case passed in both clean runs. Its timeout and access limits were unchanged.
NOT RUN: optional 390px approval browser test, full root suite, independent review
and fresh-install control journey. Takeover remains an internal first split.

## Review fixes and source checks — 11 October 2026

Source: `935882c3`. Rebased onto `origin/main` at `5f75ec5b`; the rebase finished.
Kept main's provider, memory-preview and member-removal changes alongside control intent.
Environment: Linux, Node 22.23.3, disposable NATS and OpenFGA, PostgreSQL at
`127.0.0.1:55432`, a real bridge socket and the pinned gateway with a recording upstream.
This was not a fresh silo. No paid model calls were made.

Tests were committed first: `b4e39876` before the bridge fix in `530cd296`, and
`0720cbfd` before the approval fix in `935882c3`. All four bridge regressions failed
before the fix. The unchanged approval-stream assertion exposed unrelated budget reads
introduced by the rebase. That assertion and the new unavailable-budget test failed
before approval activity was separated from provider-mode checking.

PASS: two final runs of all six changed test files, each with 109 passes and one
optional browser skip. They took 396.10 s and 457.67 s. Both used `nice -n 10`,
`PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres` and one worker.
The files were `bridge-control`, `takeover`, `approvals`, `live-view-activity`,
`computer-summary` and `memory-rights`.
PASS: 25 provider/activity regressions and the existing stop/reconnect regression.
PASS: lint, workspace typecheck and check:events (109 types). Lint includes Knip
and lint:changelog; it reports 15 existing warnings and no errors.
The two authority test files remain unchanged.

Logs: `/tmp/p3-17-pr1-tests-final-1.log`, `/tmp/p3-17-pr1-tests-final-2.log`,
`/tmp/p3-17-pr1-provider-regressions.log`, `/tmp/p3-17-pr1-stop-reconnect.log`,
`/tmp/p3-17-pr1-lint-complete.log`, `/tmp/p3-17-pr1-typecheck-complete.log` and
`/tmp/p3-17-pr1-events-final.log`. Failing-first logs are
`/tmp/p3-17-pr1-red-final.log` and `/tmp/p3-17-pr1-approval-red.log`.

NOT RUN: optional approval browser test, full root suite and fresh-install control journey.
The orchestrator's narrow verification and hosted CI are still pending.
Remaining individual guard tests are recorded in issue #302.

## Final load checks — 11 October 2026

Fetched origin and rebased onto `origin/main` at `55336ff8`, which includes the
group and ownership read changes. The rebase finished. The tested branch source
is `717e64ad`. Conflict resolutions keep both destination rules and control
records in exports, audit fields and documentation.

The merge train reported that both concurrent approved requests returned HTTP 503.
That failure did not return in three isolated approvals runs on the branch or
one on main. Under the requested rerun rule, this was a load failure. No runtime
fix was needed. Access deadlines and all test assertions stay unchanged.

| Source | Isolated run | One-minute load before starting | Result | Seconds |
| --- | --- | --- | --- | --- |
| `717e64ad` | Branch 1 | 11.18 | 42 passed, 1 optional skip | 338.91 |
| `717e64ad` | Branch 2 | 15.67 | 42 passed, 1 optional skip | 277.29 |
| `717e64ad` | Branch 3 | 9.71 | 42 passed, 1 optional skip | 305.04 |
| `55336ff8` | Main | 11.02 | 38 passed, 1 optional skip | 286.86 |

PASS: all six changed test files twice, with 109 passes and one optional browser
skip each, in 494.26 s and 484.42 s. These runs include stop delivery after intent,
uploads held during preparation, approval and old-token refusals, viewer access
and memory rights. Both use the supplied `PG_TEST_URL`, `nice -n 10` and one worker.
The three protected files, `approvals.test.ts`, `authority.test.ts` and
`authority-volume.test.ts`, were not edited during this round.

PASS: full lint, workspace typecheck, event catalogue (111 types), Knip and
changelog validation. Lint reports 15 existing warnings and no errors.
Logs are in `/tmp/pr335-last-round/`: `approvals-head-{1,2,3}.log`,
`approvals-main.log`, `changed-tests-{1,2}.log`, `lint.log`, `typecheck.log`,
`check-events.log`, `lint-unused.log` and `lint-changelog.log`.

This used disposable NATS and OpenFGA, local PostgreSQL and a recording upstream.
NOT RUN: optional browser test, full root suite and fresh-install control journey.
The final PR comment records hosted CI after pushing this receipt. The merge train
owns landing; this round does not merge the PR or request another review.

## Computer history reuse checks — 11 October 2026

Runtime source: `c1f47186`, the rebase of `ed6c5b4b`. The branch contains main
`1327e7e9`, and the rebase finished. Later commits only correct Markdown spacing
and record these results. The watcher gets pending control from its existing
computer history and checks the stream position again before sending new work.
An unchanged position opens no new event read. A changed position reloads history.
The final file check shares this behaviour after ownership and delivery-history
reads. Direct bridge callers retain the shared control-summary check.

Before: both reported replay tests failed at exact head `7d4f0092` in 20.12 s.
The personal/private-team test counted computer reads on passes 2, 3 and 4.
The posted-turn test counted two computer reads where at most one is allowed.
After: both unchanged assertions passed together in 34.72 s. The focused control
and tool tests passed 19 tests in 51.30 s. Cached checks also hold intent saved
after the first snapshot, during chat and membership reads. Both direct and
cached checks keep saved stops available and hold late uploads.

PASS: two eight-file runs, each with 153 passed tests and one optional browser
skip. Run 1 took 724.16 s; run 2 took 561.26 s. The six PR files are
`approvals`, `bridge-control`, `live-view-activity`, `takeover`, `computer-summary`
and `memory-rights`. The set also includes all `bridge-replay` and
`bridge-turn-tools` tests. Both runs use the supplied `PG_TEST_URL`, `nice -n 10`
and one worker. An earlier batch was interrupted when another process rebased
the worktree. It is excluded from the evidence.

PASS: full lint, workspace typecheck, event catalogue (112 types), Knip and
changelog validation. Lint reports 15 warnings and no errors. The rebase dropped
blank lines before two README headings. They were restored, then lint passed.
No protected test was edited by this fix. The rebase retains main's membership
fixtures and participation-stream correction. No assertion or access, money or
memory check was weakened.

Logs are in `/tmp/pr335-computer-cache/`: `before-7d4f0092.log`,
`after-focused.log`, `control-focused.log`, `rebased-tests-{1,2}.log`,
`rebased-lint-final.log`, `rebased-typecheck.log`, `rebased-check-events.log`,
`rebased-knip.log` and `rebased-lint-changelog.log`.
Tests use disposable NATS and OpenFGA, local PostgreSQL and real bridge sockets.
NOT RUN: optional browser test, full root suite and fresh-install control journey.
The PR comment records hosted CI on the pushed head. The merge train owns landing.

## Memory input rebase checks

The [rebase receipt](../../docs/process/p4-13-pr1-rebase-repair.md) records the
branch repair, focused fairness comparisons, failed checks and subsequent runs.
It records the same fairness failure on main and the slow history reads under load.
It makes no live qualification claim.

## Exact tool review

`POST /api/org/integrations/:serverId/review` requires a same-organisation Owner/Admin
session and same-origin request. Input: `commandId`, `expectedSequence`, `policyRevision`,
`catalogueDigest`, `connectionId`, `accountMode`, and every tool’s `name`, `revision`,
`reviewDigest`, `mode`. The server supplies `reviewedBy`. Success is 200, stale or incomplete
evidence is 409, invalid input is 400, and unavailable services return 503.

Approval, bridge tool-offer and memory test fixtures save `mcp.server_reviewed`
before enabling tools. The review names the saved catalogue, connection, account
mode, cost and approval details. Fixtures publish after choosing a wider mode.
Memory Ask fixtures include complete review details. The bridge fixture includes
the saved `stepUp: false` field when calculating its review digest.

## Exact inventory source checks — 11 October 2026

The tests were committed before the fix. They first failed on wildcard reads,
501 expanded people and 101 groups. A second failing test required unknown routine
and connection history when overflow prevents a complete read.

PASS: the two changed test files ran twice with the supplied PostgreSQL URL,
`nice -n 10` and one worker. The three-file run passed 31 tests in 66.71 seconds,
including unchanged member-removal regressions. The second run passed all 18 tests
in the two changed files in 53.85 seconds. Both used real NATS, PostgreSQL and
OpenFGA. Online member replay rebuilt the index without changing permissions.
The two authority test files remain unchanged.

PASS: full lint, workspace typecheck, event catalogue (112 types), Knip and changelog checks.
Lint reports 15 existing warnings and no errors.
Logs are `/tmp/p4-23-pr3-tests-final-{7,8}.log`,
`/tmp/p4-23-pr3-typecheck-final.log`, `/tmp/p4-23-pr3-events.log`,
`/tmp/p4-23-pr3-knip.log`, `/tmp/p4-23-pr3-changelog.log` and
`/tmp/p4-23-pr3-lint-complete.log`.
NOT RUN: full root suite, independent review and fresh-install qualification.

## Inventory upgrade guard

A departure or access review requires `inventory_inputs_backfill.completed = true`
for version 1 before reporting complete. A category's latest position cannot
replace this check. Online member replay replaces the marker and index in the
same transaction. The final removal check reads member generation and small index
metadata; it does not aggregate category maxima again. Permission receipts remain
required. An interrupted first replay must be fully rebuilt before completion.

`test/people/inventory/member-inventory-volume.test.ts` pauses projection while saving 10,001 valid
unrelated read receipts. The departure route returns 200 within two seconds, with
a complete or explicitly incomplete review. It never reads global numbered events.
After projection, the empty review and its revision match the original. Existing
removal tests keep their target-history, receipt and concurrent-message assertions.

## Inventory fix checks, 11 October 2026

Tested source: `c90e7160b61f48a6b4710753a4ca9f48cc049144`, rebased on
`897e42d3591b4cfa0ab96e5427a7b01963d0a01c`. The rebase completed and the base is
an ancestor of this branch. Tests were committed before implementation. The volume
case reproduced HTTP 503; the upgrade case reproduced a falsely complete empty
review. Both now pass. Creation tests also refuse a second audience while preserving
normal and history-checked category retries.

PASS: two final runs under `nice -n 10`, with at most two workers per suite:

| Tests | Each run | First run | Second run |
| --- | --- | --- | --- |
| Four server files: member inventory, volume, inventory and member removal | 103 passed | 152.89 s | 109.19 s |
| Projection rebuild and runner | 11 passed | 34.19 s | 28.54 s |
| All event-store tests | 94 passed | 84.74 s | 79.51 s |

The server fixtures used the supplied `PG_TEST_URL`. Projection fixtures used a
throwaway PostgreSQL 17.6 container on a random port. NATS, PostgreSQL databases
and OpenFGA were disposable fixtures, not a fresh silo installation. The throwaway
container was removed with its volume after the tests. The volume case returns
HTTP 200 within two seconds without reading global numbered events. After projection,
its empty result and revision match the original. Existing removal tests pass,
including pending and projected target history, receipts and concurrent messages.
Both authority test files remain unchanged.

PASS: full lint, workspace typecheck, event catalogue (113 types), Knip and changelog
checks. Lint reports 15 existing warnings and no errors. Logs are
`/tmp/p4-23-pr3-{tests,projections,event-store}-latest{1,2}.log` and
`/tmp/p4-23-pr3-{lint,typecheck,events,changelog}-latest.log`.
NOT RUN: full root suite and fresh-install qualification.

## Final configured MCP sends

Explicit dispatch routes use `mcpDispatchRouteSchema`; the startup list is empty.
Routes without a generation and the reviewed atomic revision header remain unavailable.
All installed servers use this path, including Odoo; no adapter chooses a weaker rule.
The models process reuses its silo leadership lock. It checks that connection immediately
before forwarding, through a callback supplied to `startDecision`. A dead connection
refuses the send. A new process cannot accept the old process's permits.

The [library contract](../../libs/tools/review/README.robot.md#conditional-writes)
describes the required backend preconditions. Hosted startup and image admission remain
unavailable; a configured route does not qualify either. The built-in memory backend
continues to check its signed context. No new budget gate or database business rule is added.

## Tool access explanations

[Tools](../../libs/tools/catalogue/README.robot.md#access-explanations) checks
the grants and saved policy after the route has checked who can see the result.
The [API contract](../../docs/api/members.md#tool-access-explanations) describes
the own-member and admin read, safe fields, strict inputs and bounded member
availability extension. It reuses the landed exact inventory inputs from #344.
Publication acknowledgement and usable profile selection remain unfinished, so
availability stays closed. Company account metadata and screens are later work.

The tests were committed before implementation. They reproduced missing route
and overflow handling. Tests use disposable NATS, PostgreSQL and OpenFGA.

Tool explanation reads check current Owner/Admin access or the viewer's saved,
checked requester grant before loading tool rules. Inaccessible and unknown servers
and tools return the same 403 body. Permitted missing-grant replies omit all policy
fields. When incomplete inventory cannot prove grant absence, the read returns
503 rather than claiming a grant is missing. A failed permission check without
a server row also returns 503. Admin detail can still distinguish an IAM
outage when the recorded server grant row is available.

[Server](src/integrations/access/explanation-routes.ts) checks the signed-in member,
origin, server id and query. It stops waiting after ten seconds. Only this
route can call `@opencrane/tools-catalogue-explanation/explanation` to check the viewer
and [load the explanation](../../libs/tools/catalogue/explanation/src/tool-explanation.ts).
The [checked request](../../libs/tools/catalogue/explanation/src/tool-explanation.types.ts)
keeps the requester, assistant and tool together. The [failure tests](test/tools/catalogue/integration-refusals.test.ts)
keep an error about the wrong silo distinct from an ordinary rejected object
with the same message.

The regression tests reproduce private-server probing and grants applied in OpenFGA
while the members projection is paused. They also check unknown tools, permitted
member and admin detail, permission-only replies and failed visibility checks.

Grant absence uses a separate completeness result for the group, assistant and grant
inputs, including permission receipts and a final check of those stream positions.
Pending chat or computer tables do not turn a checked grant absence into a failed
read. The ordinary departure completeness checks stay in place.

## Nightly memory history

The existing maintenance GET now includes up to 20 payload-free run records,
newest first, capped at 16 KiB. The current binding member alone can read this
status; scope read permission remains required. Other members receive 404.
Checkpoint and generation checks reject stale or rebuilding tables. Reads still
check access once. A prepared result names its 100-cent root, model and provider;
dispatch stays disabled.

## Effective shared child reads (#90, PR 2)

All existing HTTP message, approval, file and change-status reads use the same
conversation access check. Shared children require active silo membership, a
current recorded child join and OpenFGA read permission with an applied join receipt.
Inherited joins also require the reader's and creator's exact original parent joins
and the creator's current silo membership. Checks repeat these saved dependencies
after OpenFGA replies. A removed or replaced parent join never restores inheritance.
A valid explicit child join does not depend on parent or creator membership.
Retained shared history starts at child creation; access still uses the current join.
File reads keep their separate file restrictions and do not grant parent file access.
Child approval reads omit other requesters before loading or decrypting their reviews.
The [Tools reader](../../libs/tools/approvals/src/requests.ts) checks indexed positions
and reads the events after the audit checkpoint up to the captured log position. Each listing fetches
one saved request event per indexed approval, then reads its approval stream for
current state. This keeps earlier unrelated silo events out of approval discovery.

If the audit projection stops, each listing scans the whole growing range after its
saved position, including unrelated events. New approvals and later cancellations
remain visible because the event log still supplies their state. Requests do not
cache that range between polls. Listing keeps its ten-second deadline and returns
503 if it cannot finish; a stopped projection can therefore make polling slower or
unavailable. Resume or rebuild the audit projection to shorten the range. The
[qualification ledger](../../docs/process/ledger.md#approval-listing-reads) records
the stopped-projection time and the request count for 50 approvals.

Sockets watch member and child participation streams. Inherited sockets also watch
parent participation and creator membership. Their existing independent 100 ms poll
checks removals while content is blocked and closes denied sockets within two seconds.
Reads never open a write check. Writes include these small dependencies in their
existing two-second check. Creation reads stop after the first event; no access check
reads conversation history or watches conversation activity.

Feed replies select permitted display fields before returning prose. Shared child creation and
list rows omit origin and parent join references. Unrecognised feed event types
return 503 without rows until they have a safe display contract. Lists retain the bounded scan,
visible activity, title search and join-time rules from #352. Child invitations use
the participant routes described below. Child creation, origin and summary APIs remain planned.

`test/conversations/access/permissions/children.test.ts` covers stale IAM parent removal, creator parent
and silo departure, removal/rejoin, explicit child history, blocked socket delivery,
HTTP/approval/file/status refusal and list filtering.
`test/conversations/access/permissions/long-chats.test.ts` checks 100,000-message
activity, reads approvals and change status and keeps a child socket open.
Checks and fresh-install qualification are recorded in the draft PR. Fresh-install
qualification: NOT RUN. This is backend access support, not a complete child journey.

## Saved turn memory accounting (P4-15 PR 2, first part)

`readChatFacts` now returns an internal `memoryContext` rebuilt from trusted
`agent.memory_context_recorded` events. It keeps up to 32 unique scope/id/revision
references, one initial load and four recall replies totalling at most 64 KiB.
Empty recalls count. Each reply is at most 16 KiB. Initial input may contain
32 references; each recall may add at most 20. References are never evicted.
The summary binds requester, assistant, computer, computer generation, conversation,
turn, thread, input generation and projection generation. Scope positions cannot go
backwards. Call and dispatch digests cannot be reused. Repeated identical event ids
are harmless; conflicting data is refused. Invalidated and ended contexts retain
references. Closing the turn also ends its context. Replay creates no execution permission.
The summary also reads conversation closes saved on the participation stream.
It reports the context as ended and keeps its references on both a fresh read and a cached read.
A participation-stream close can arrive during a conditional conversation append.
The summary still checks and retains late preparation and recall records as accounting.
Closure stays separate from those records, so a cached read cannot stop later replay.
Every returned context stays ended. Initial loads after closure, loads after a turn
completion, and invalid or repeated evidence still fail their existing checks.
The history read has its own time limit; access checks keep their small stream set.
The summary copies its result and counts retained evidence against its existing RAM cap.

The first test commit failed 25 tests before implementation. The focused tests cover
schema refusals, mixed-scope accounting, generation changes, recall/reference bounds,
terminal expiry metadata, concurrent summary reads and real NATS conditional append
races with a discarded reply.

The next part connects governed MCP recall to these same events. It appends prepared
once, then loaded before returning each complete reply, including its proof. Each append
uses the checked conversation position. A conflict or uncertain result returns 403 with
no text or proof; there is no automatic retry or resend. Saved references remain loaded
even if the response is withheld or lost. The existing one-use dispatch digest and a
hash of callId prevent replay. Empty replies count towards the four-recall limit.
The writer checks current page references, supporting keys, expiry, scope position,
projection generation and current access before saving and again before release.
It reads chat and scope history before the final short access checks.
The production route tests close the conversation before preparation, between preparation
and loading, and after loading. Each returns only a refusal, then reads the ended
accounting through both the cached summary and cold replay. A later recall is also refused.

Recall chooses `inputGeneration` before sizing or signing its reply and uses that same
value in the prepared record. The proof remains part of the exact saved reply byte count.
Agent remember reads the existing `readChatFacts` evidence before final access checks.
It refuses absent, prepared-only, empty, invalidated or ended evidence. Immediately before
append it reads only conversation rows after the saved sequence, including participation
closes, and refuses new evidence or closure for that turn. The command validates all
loaded references, including expiry, corrections, tombstones and supporting keys.
After that tail read it checks rights again under the original deadline. The write keeps
its original access snapshot, so revoking and restoring a grant cannot revive that check.
The production MCP route tests change the assistant's write grant during this read,
with and without restoring it. Both require HTTP 403 and an unchanged memory stream.
The store now receives that original `decisionAuthorityFence` as `checkAccess`.
It samples the log position, checks the small access streams and uses the existing
NATS conditional publish to require both that log position and the memory scope position.
A saved change after the check therefore refuses the append too. This does not read or
watch conversation history. The original two-second deadline still applies.
The route tests also revoke the write grant and disable the assistant immediately before
calling the real store append. Both require HTTP 403 and an unchanged memory stream.
A definite conflict returns HTTP 403 after checking for an earlier saved command.
A changed access stream also returns HTTP 403 and keeps the command recovery record.
Lost replies and failed access reads keep the existing unknown result and receipt recovery.

Row 2 still needs complete loaded-set checks before model/tool dispatch and turn grant
renewal, after #396 and p4-11-pr2c. Correction target proofs remain deferred; agents cannot
correct or forget. Storage with no loaded memory remains row 6. Native memory stays off.
Public feed responses remain unchanged.
Fresh-install qualification and real model/tool calls: NOT RUN.

## Renewal after budget stops (P3-14 PR 3; Part of #55)

`turnCommand` checks the saved turn and immutable payer before returning a renewal.
`turnBudgetStop` shares the models budget fold and compares the original queued message
position with applicable stops, including recovered limits. It reads the
budget history before the two-second membership check and only new rows afterwards.
Membership is checked before reporting a spending refusal, including after the final
budget read. Closed turns and conflicting thread requesters keep their access refusals.
A refusal closes the turn through the existing lifecycle command. No pass is returned.
Other payers remain usable. New personal-payer admission keeps its existing summary
and at most two new budget rows in its volume test.

The memory integration test checks the real shared sender and memory HTTP backend:
a stopped pass reaches neither the backend nor a new budget admission, and a
renewed pass cannot reopen the stopped turn. Native execution remains disabled.

## Provider switch-on (P4-22 PR 4e; Part of #104)

The provider route table exposes the [switch-on command](../../docs/api/providers.md#switching-on-managed-calls).
It uses the existing session, organisation, Origin and error handling.
[Models](../../libs/models/providers/changes/src/provider-change.ts) also
looks up the saved marker on the silo budget stream and checks provider management
permission and its creation receipt. The status route checks current administrator
access again before returning a saved result or a missing receipt. A missing receipt
cannot prove that a write failed.
The command tests also cover duplicate usage and settlement delivery, zero-cost
release, completion races and restart/replay (PR 4f). The saved marker does not let
a POST retry bypass an unresolved hold or send. A retry with late unknown settlement
returns 403; the status GET still returns the original historical receipt. This does
not undo switch-on. A hold reopened during the retry's history reads returns 409.
An accepted zero-cent resolution with non-dispatch evidence releases a reopened hold
once when no final amount conflicts. Tests check successful retry, redelivery,
server and actor restart, and projection replay. Conflicting usage keeps the full
hold and refuses retries through the same recovery steps. Sends without a reservation have no completion writer yet and
remain refused. The fixture records zero provider requests and custody reads during
replay. Models startup, dev-stack wiring, switch-off, retirement and UI are outside
this part. Fresh-install qualification and paid calls are NOT RUN.

## Dispatch catalogue capture (#48 PR 3b, first split)

The private launcher supplies Agent Gateway’s [catalogue monitor](../agent-gateway/src/discovery/remote-catalogue-watch.ts)
to `models-main.ts` under the budget leader. It polls at most
32 discovered remote catalogue rows in this silo, ordered by server id. It waits at most
one second before polling again. Short catalogue TTLs bring the next poll forward.
Registrations without discovery wait for the installer. Missing and overflow rows refuse calls.
The whole membership read has a one-second deadline. Failed or timed-out reads hold calls,
and a late result cannot restore membership. Before removing a previously successful
watch, reconciliation saves the failure so recovery cannot reuse old approvals. A failed
save retains the held watch for retry. Membership polls
continue while captures run; a stalled worker cannot extend saved catalogue expiry.

The shared policy summary keeps the latest saved registration and credential-free
connection. Renewal and capture read only events after its saved position. The
registration still identifies the server and checks the bundled Memory installation.
`remoteRequest` checks public DNS, pins addresses and verifies the TLS hostname.
[`discoverInventory`](../../libs/agents/catalogue/src/discover.ts) checks each page and
the complete tool list. The install worker imports it from `@opencrane/agents-catalogue/discover`.
Production injects no resolver or CA. The shared watch keeps its 30-second attempt, inventory bounds,
one capture per server and shortest discovery/page TTL, capped at 300000 ms.
Checks start after one quarter of short TTLs, with the existing 30-second margin for longer TTLs.
A timer starts the next poll even when the main models loop is busy. Zero TTL still refuses.
Unchanged, continuously fresh checks preserve policyRevision and waiting approvals.
The watch compares the latest discovery's `io.opencrane/expectedRevision` declaration too.
A withdrawn or changed declaration holds dispatch before the event append and saves the new
discovery through `mcp.tools_changed`, even when the tool hashes are identical.
Dispatch therefore cannot keep using a declaration the server has withdrawn.

Removing a row aborts capture. Unfinished captures and unresolved drift holds retain their
bounded slot. Restart, outages and leadership loss close calls; recovery invalidates old
approvals before recapture and cannot clear drift or invent an acknowledgement.
Zero-TTL per-use proof, discovery credentials, hosted lifecycle wiring and fresh Stage B
qualification remain outside this source part.

## Publication preparation (P3-4 PR 2a; Part of #45)

`POST /api/org/integrations/:serverId/publication` uses the review route’s session,
organisation, admin and Origin checks. Input is commandId, expectedSequence and reviewRevision.
Success returns status and the original saved sequence. Changed retry input conflicts.
The server computes fragmentDigest, saves one MCP event and writes no grants or approvals.
Only credential-free, current reviewed catalogues qualify. A drift hold does not prevent
preparing an exact reviewed replacement; it still prevents calls until the matching
live gateway receipt and a fresh watch capture. An outdated review cannot prepare a
replacement. No preparation worker is connected.

## Internal child requests (P4-8 PR 6 and PR 6b)

[Conversations](../../libs/conversations/children/requests/src/child-requests.ts)
exports review, intent, creation and first-input commands. The parent
history loads with a ten-second deadline before the two-second access check. Each write
checks membership, current parent joins, assistant permission and owner/payer membership.
The source must be the requester's own human message in an open group. The default
upper bound is 1,000 cents. Request retries compare the frozen choices; another request
id for the same source returns the original intent. Stage ids hash silo, parent and source.
Creation copies the saved joins, including people later removed; inherited access still
checks the original joins. It never replaces them with new people. Parent closure blocks
creation at admission; closing immediately afterwards is not an atomic cross-stream check.
`addChildFirstInput` takes the same input as creation.
It reads parent and child history with separate ten-second deadlines, then checks
current requester access within one two-second write check. It watches only member,
participation, assistant and team streams. The child must already exist and match the
saved intent, including `origin.firstInputId`. Its creation must have an OpenFGA receipt;
otherwise the command throws `ParticipationApplying` and appends nothing.

The command copies only the exact source prose into the child's `utterance`.
It appends one `message.posted`, with the requester as human author and principal, the
original content type and no execution mode. The intent's first-input id is both event
and command id. The expected sequence is the creation's position. Saved retries compare
prose and the other command fields, returning the original row.
A different saved record throws `ChatConflict`, including after NATS deduplication expires.
`test/conversations/children/activation/child-first-input.test.ts` uses real NATS, PostgreSQL and OpenFGA to check these rules,
concurrent calls, neighbouring parent messages staying private and rebuilds saving no events.
The reviewed child start route now calls these functions. It starts no turn or spending.
Live qualification: NOT RUN.

## Hosted registration — first part of P3-6 PR 4

`POST /api/org/integrations` accepts a strict hosted body: kind `hosted`, locator,
platform (`linux/amd64` or `linux/arm64`), upstream `{ host, port }` and commandId.
The upstream uses egressDestinationSchema; omitted port means 443. Tags, including
tags alongside a digest, are refused. Only SHA-256 image locators are accepted.
Success is 202 with status appended, serverId and `chg_<commandId>` as changeRef.
Changed input or another admin reusing the command returns 409.
`GET /api/org/integrations/changes/:commandId` returns applied with the original
sequence and registeredAt, or unknown. Both routes require current admin access.
The GET checks access once without starting a two-second write deadline.
New credential-free installation requests remain checking; the worker saves no
rejection and performs no discovery or network request. Older hosted records and
built-in memory retain their existing rules.

Dated receipts and the admission GET are implemented below. Recheck commands and
evidence storage remain for part c. Image fetch, scans, deployment and evidence bytes are outside this part.
Fresh-install qualification: NOT RUN.

Own checks, 14 October 2026: PASS — 39 selected tests twice across
`hosted-registration.test.ts`, `startup-mcp.test.ts` and `memory-startup.test.ts`.
The event security suite also passed. Tests used disposable NATS, PostgreSQL,
OpenFGA and gateway fixtures. Catalogue replay used the apps/ops command.
The first memory run lacked the gateway binary; both complete runs passed after
the pinned fixture tool was installed. No full root suite or live journey ran.
After the final route and test-helper cleanup, all 14 hosted registration tests
passed twice again. Full workspace typechecking and the final server typecheck passed.
PASS — full lint (including Knip and changelog validation) and check:events.
Typed lint reported existing function-length warnings only.

## Queued admission after a spending stop

New turn admission passes the saved human message position and the payer selection
into the existing provider/budget summary. Personal work uses the default selected
before that message was saved. Admission checks once before starting the computer
append and again after it returns, reading only new budget events within the short
write check. Renewal keeps the message position, including a start saved after
a stop and a limit increase. Tests pause that append and verify the recording gateway
issues no send permission before the asynchronous handler runs. The check after
append confirms spending and membership. Provider switch-on retains its existing
gateway refusal for a legacy start that was already being saved.
A saved budget turn stop also closes that turn in the chat summary. Legacy member
stops retain their previous fold. Read and viewer authority checks are unchanged.
The bridge sends saved budget Stops before that chat's uploads or turn frames.
It excludes every budget-stopped message from turn delivery, including after a
limit increase or reconnect. It keeps the first saved stopId and sends only type,
turnId, conversationId, reason and stopId. Member Stop frames keep their old shape.

Per-socket timestamps space budget Stop retries at least one second apart. A new
socket sends Stop on its first conversation pass after the resume handshake.
A saved terminal report or computer turn close ends retries. The bridge never
appends a Stop. Pending Stops use the existing polling retry path and the same
chat history read as an unaccepted turn; they add no budget read or access check.
After connection opening and each delivery preparation wait, the bridge checks the
conversation position and reads only new rows. It sends newly saved Stops before
releasing files or turns, and drops a selected turn if a new Stop ended it.
Immediately before a turn frame, it reads new rows directly from the last saved
position even if the earlier position reply reported no change. This catches a
Stop saved while that reply was waiting. The socket regression pauses the final
position reply on reconnect, saves a Stop, and requires Stop without a turn frame
in that same pass.
These reads have their own ten-second deadline and do not use an authority fence.

Approval polling remains independent of conversation processing. After checking the
saved approval belongs to this assistant and turn, it reads the conversation again
before sending a settlement. It sends that turn's saved budget Stop first. Both
paths share the socket's Stop timestamps, so a concurrent poll does not duplicate
the frame or shorten its retry interval. A failed Stop read keeps the approval
waiting for the existing retry. The real watcher tests cover computer-history and
approval-history delays of zero and 300 ms in all four combinations.

P3-14 PR 4b tests use real NATS, PostgreSQL and OpenFGA, plus the real computer
channel for different saved payers on one team computer.
Repeated budget Stop frames share one successful native interruption for the exact
turn. Different turns keep separate interruption work, even on the same computer.
The channel test waits for the repeated frame to be processed and requires exactly
one interruption. It also checks that the other payer keeps its grant and tool list,
can renew its grant and can complete without a saved Stop.

P3-14 PR 4c keeps one conversation delivery pass running while the main watcher
continues polling every 250 ms. During an unfinished pass it reads saved Stops
separately, using the same per-socket retry timestamps. Each chat has at most one
unfinished Stop check. Polling starts checks without waiting for other chats, and a
failed check retries on a later poll. Approval checks continue too.
An ordinary delivery pass skips a chat while its Stop check is unfinished and
retries it on a later poll. Other chats continue even after a file receipt arrives.
It reuses the chat list until events or projection catch-up change it, and leaves
unchanged finished chats unread.

The transfer queue sends one file at a time. [Delivery](src/files/delivery.ts)
waits for each 64 KiB block to flush before sending the next. The whole transfer
has 90 seconds. Its receipt must match the file id and digest. A missing outcome
means `saved`. The computer can also report `kept_existing` after a member's edit.
Bad JSON closes the socket with code 1008. A mismatched digest fails delivery.
The [socket tests](test/files/delivery/file-delivery.test.ts) hold send callbacks on a
local connection. A failed send, disconnection or timeout releases this
transfer's listeners and timer. A callback arriving after that failure
cannot send more data. The chat waits for the recorded receipt
before delivering its next turn. Shutdown closes sockets before awaiting the pass
and every unfinished Stop check.
The signed bridge gate still precedes resume on every connection.

`test/budgets/stops/bridge-budget-watcher.test.ts` uses real NATS, PostgreSQL and OpenFGA with a
personal assistant and a scripted socket. It holds file receipts and checks Stop
arrival within two seconds in another chat, in the same chat and after reconnect.
Four more global polls must leave the file sent once and turns waiting for the receipt.
Holding that chat's next history read still lets another chat's Stop arrive within two
seconds and lets approval polling reply. A failed chat read alongside another held
read must leave just one unfinished read after repeated polls. Shutdown waits until
that read finishes and closes the socket without a test-supplied receipt.
Releasing a file receipt during another chat's held Stop read leaves exactly one
active read. A third chat can receive a new turn before that read is released,
and the saved Stop arrives after release.
It also checks recovery of Stop-only work after computer or assistant history fails,
without saving a new event. Temporarily narrowing each guard to waiting messages makes
its test fail. Fresh-install qualification is NOT RUN. Computer grant removal,
status APIs, screens and member Stop changes remain outside this part.

## Reviewed child participant commands (#91, first part)

The [child invitation contract](../../docs/api/group-chats.md#child-only-invitations)
defines acknowledgement, saved retries and removals. The command reuses group
participant handling and the existing explicit-child event, projection and IAM shapes.
Its final write check includes `inheritedChildSubjects` alongside caller, target
and child participation streams. `test/conversations/children/requests/child-participants.test.ts` uses real NATS,
PostgreSQL and OpenFGA to check invitations, refusals, replay, saved retries and
socket removal. The fixture follows `childSession` in the access regression tests.
The tests declare the existing OpenFGA SDK 0.9.8, licensed Apache-2.0, as a development dependency.
Origin, summaries, child creation and fresh-install qualification remain NOT RUN.

Saved child self-removal retries are checked before conversation participation. Only the
active silo member who saved the removal can recover it. Matching input returns the
original sequence; changed child review positions return 409. Recovery appends nothing
and grants no conversation access. HTTP tests also check refusal of another caller,
messages, participants, files, approvals and a new socket subscription after recovery.
The guard tests cover direct/private routes, a non-creator with OpenFGA management
permission, absent removal targets, and changed saved subjects and principals.

## Memory forget HTTP

`POST /api/memory/:scopeId/facts/:memoryId/forget` accepts only `commandId` and
`expectedRevision`. An active person can forget their own person-scope fact. Group
forget requires current event-backed membership, OpenFGA team membership and applied
`memory_read` and `memory_write` grants. Assistant notes require the current personal
owner or owner-group membership, an active assistant, `actsFor` and both notes grants.
Read-only and write-only callers cannot forget or recover an original forget receipt.
Shared chat sources remain refused, as for shared remember commands. A member statement
does not restrict a group fact to its original author. Agent shared writes remain disabled.
The server checks saved metadata, including historical dependencies, without opening keys.
It reads scope history before the two-second `authorityFence`. That check watches only
member, assistant, relevant team and grant streams, and runs again before append.
Reads check current rights once, with no write deadline or conversation watch.
The command uses remember's command reference and lock, then makes one conditional append.
Its durable attempt record prevents a second append after a lost reply, including after restart.
Unknown attempts stay unknown; startup must never use them to recover or destroy a key.

An accepted receipt contains operation, outcome, changeId, memoryId, revision, scopeId,
audience, acceptedAt, hidden and cleanupStatus. The changes GET reads tombstones and matching
cleanup events directly, without custody or projection catch-up. Completion is final and adds
forgottenAt; unavailable cleanup keeps hidden true. No receipt includes fact text or key references.
The HTTP tests run accepted shared forget requests through the queued cleanup worker.
They check revision and candidate key destruction, forgotten status, exhausted cleanup,
and facts staying hidden during projection rebuild.
Scopes and detail advertise canForget from these current rights. Forgotten detail
returns HTTP 200 with status unavailable and reason forgotten. Public memory MCP discovery remains recall-only.
Fresh-install qualification remains NOT RUN; no screens, model calls or dev stack are included.

## Hosted image admission receipts

`GET /api/org/integrations/:serverId/admission` requires a current admin and uses
readActiveMember, with no two-second write deadline. It returns the models fold,
including queuedAt and per-check reasonCodes. Unknown or foreign-silo servers return
404. POST has no route. No HTTP route writes check results. All-pass admission still
starts no discovery and leaves the hosted dispatch refusal in place.
Rechecks and evidence storage belong to part c. Fresh-install qualification: NOT RUN.

## Saved chat budget stops (P3-14 PR 7a; Part of #55)

`GET /api/conversations/:conversationId/budget-stops?turnId=…` reads saved history
within ten seconds, then calls `requireMember` once with `write: false`.
The turn must be a visible human message. Roles grant no extra chat access.
The strict protocol reply gives matching scope, period, cause, reset and remedy;
only the message author receives `limitCents`. Work includes this chat's visible
recorded turns only. A terminal report, computer close or loss proves execution ended.
`positions.stop` is the budget stop position; `turn` is its chat stop record position
or null. The other positions are the last conversation, computer and budget rows read.
Loading failures still pass through that read-access check before any reply.
Callers without access receive the same 403 refusal as for an unknown turn.
Authorised readers receive 503 for missing stop details, unfinished handler work,
and failed or timed-out reads.
Tests use real dependencies and a fresh store connection. No read appends or sends work.
The reply includes `calls` in saved event order for this conversation and turn only.
Reservations use their id as `reference`; unreserved dispatches use their call id.
A dispatch joined to a reservation appears once. An unknown settlement means
`possibly_sent`; confirmed non-dispatch means `released`; other settlements mean
`charged`. Without settlement, admission means `possibly_sent`, even after expiry.
Expiry without dispatch means `released`; otherwise the reservation is `held`.
A zero-cent charge remains `charged`.
Only the requester receives `heldCents` for held or possibly sent calls, or
`chargedCents` for charged calls. Participants receive references and statuses.
Tests compare all four statuses after server restart and on a second store connection,
with unchanged stream positions, computer lifecycle and recording upstream counts.
Row 7 is implemented; row 8 consumes these statuses. Live qualification is NOT RUN.
Root stops remain with #90.

## Reviewed child answers

The [publication routes](src/chat/commands/publications.ts) enforce the 160,000-byte
body limit, check the signed-in member and return the
[HTTP response](../../docs/api/group-chats.md#reviewed-child-publication).
Only these routes call
[`@opencrane/conversations-children-publication`](../../libs/conversations/children/publication/src/publications.ts)
to load both conversations, review the text and save it in the parent chat.
`test/conversations/children/delivery/child-publication.test.ts` covers real NATS, PostgreSQL and OpenFGA,
retries, access refusals, closure, HTTP/socket display and projection replay.
Turn lifecycle events share the conversation stream; there is no separate result stream.
Publication samples the global log position before reading new child and parent events.
The parent append requires both that global position and the loaded parent position.
NATS checks these together when it saves the entry. Loss or terminal failure for the
selected turn therefore returns 409 `review_stale`, including after the last read or
immediately before append, with the parent stream unchanged.

A definite conflict restarts the incremental reads and validates the selected result
and current access again. Harmless child messages and another turn's loss or failure
still allow publication. Retries share a ten-second limit; sustained log traffic can
return 503 `unavailable`. An uncertain append is never retried by this loop. This uses
the existing atomic log check without moving old turn events or adding a second write.
A separate per-turn stream would reduce contention if publication traffic needs it.

All history reads precede each two-second access check. Only member and participation
streams enter `authorityFence`; neither conversation does. The tests save loss and
failure after complete history, after the incremental read and immediately before
append. The event-store test also saves a change inside the NATS publish call.
Saved publication retries keep their existing receipt and current-access checks.
Interim reviews accept a visible saved reply from an open shared-only turn, or human
text without a result reference. A completed turn cannot be labelled interim. Signed
reviews bind kind and optional result id, position and turn alongside the existing
text digest, publisher, child, parent, audience position and expiry. Human updates carry
no result fields. Partial result references are refused by the event schema.
Tests cover both kinds through all three result-change windows, human updates without
agent output, lost replies, changed-id conflicts, late access loss and signature purpose.
Files and screens remain deferred. Fresh-install qualification is NOT RUN.

## Gateway configuration worker

The budget leader starts one configuration worker with the gateway child. It reads
only `gateway-config-<silo>`, delivers the latest current request and probes it on
later ticks without rewriting it. The worker receives the root PostgreSQL `Db`
for the shared per-silo preparation and replacement lock; it must not use the
connection already holding the budget leadership lock. Restart creates a new process reference and
requires another delivery and probe. Dispatch receives an empty operator route list; the catalogue watch reads remote rows; `MODEL_MCP_ROUTES` is ignored. No call is enabled by this worker.
The worker's synchronous `acknowledged()` read is passed into dispatch options.
It is empty before live confirmation and after the child exits or the worker closes.
Authorisation and dispatch compare its generation and exact gateway stream position.
Published remote calls use their saved destination through the guarded HTTPS transport.

## Signed bridge gate delivery (P3-17 PR 2d; Part of #58)

`bridge-control.ts` sends one signed `bridge_gate` per connection after saved
`takeover.requested` intent. `readComputerControl` must return a verified phase, never
`unverified`. The ready computer, generation and Pod UID must match. The sender
checks the requester's membership again with `requireTurnMember`. Missing signing
support, changed identity, removed membership or more than 64 affected turns sends
no gate and logs only `Bridge gate unavailable`. The normal `resume` frame still follows.
A separate watcher checks known assistants every 250 ms and retries lost
connections. It reuses the conversation list from the main poll and shares computer
reads with that poll. Each assistant has one check in progress. This watcher does
not wait for conversation reads or uploads. It does not reconnect refused computers or wake
suspended computers for saved control intent.

During connection setup, `bridge-resume.ts` checks each link for a gate every 250 ms
while the server reads saved reports. The timer and direct checks share one signing
attempt. A computer stream change during signing causes a fresh request, identity
and membership check
before another signing attempt. Connection setup waits for this retry before sending
`resume`, and checks again after report replay in case intent arrived during replay.
Finishing setup or closing the socket stops that link's timer. The independent
watcher continues to check for saved intent afterwards.

Every new connection sends a qualifying gate before `resume`. Receipt parsing runs before
report parsing. The computer sends `bridge_gated` before report resume on the socket
that received the gate, and repeats acceptance after reconnect. Root stop can start
while report replay waits and active work has acknowledged interruption without ending.
Only strict `bridge_gated`, `bridge_quiet` and `bridge_unavailable` replies matching
that connection's takeover id, generation and sorted affected turns are accepted.
The first accepted epoch cannot change. Quiet requires empty preparation, running,
loaded-thread and held-approval lists, interrupted turns within the affected list,
and both executor and browser proofs exactly `unavailable`. A bad reply clears the
in-memory receipt and closes with 1008 and `Invalid bridge receipt`. A computer's
1008 close before any receipt prevents reconnecting. No signed gate enters logs,
events or API replies. After bridge acceptance, root Pod exec calls the fixed local
supervisor socket. The server caps output at 16 KiB, ignores stderr and stops the
transport after fifteen seconds. Strict receipt checks require the exact Pod,
generation, takeover and affected turns, an epoch, an empty execution inventory,
executor exit, desktop inventory, a complete or unavailable quiet proof and disabled control.

Server runs the [bridge](src/chat/bridge/bridge-control.ts) and the
[deadline watcher](src/chat/bridge/bridge-deadline.ts). Both use
[`@opencrane/computers-control-pausing/observation`](../../libs/computers/control/pausing/src/pause-observation.ts)
to check how long the original request has left.
[Pausing](../../libs/computers/control/pausing/src/bridge-pausing.ts)
checks the supervisor report and saves `takeover.pausing` with one conditional
append at the position read before `/stop`.
A computer-stream change refuses that append. The next check reads current facts
again. The command id is derived from the takeover and transition; saved history
prevents a duplicate after a lost reply or restart. The gate remains closed when
stop or append fails. Reconnection delivers the gate for pausing too. Replay only
rebuilds the phase and makes no outside call. No conversation history enters a
short access check. Receipts and affected turns remain internal.

Tests use real NATS, signing keys, sockets and the real computer bridge with a saved
signing identity. PostgreSQL supplies the watcher's conversation list. Tests hold chat
reads for 2,300 ms and require a verified gate within two seconds, for both idle and
connected computers. They hold report replay, close a turn during signing and hold
signing across replay completion. Each requires the gate before resume. Scripted
replies cover forged receipts. Fresh-install qualification
is NOT RUN. PR 2g adds strict paused/failure records and commands. Paused requires
saved pausing, a current connection's empty bridge proof and a fresh complete root
receipt with the saved supervisor epoch. Invalid or missing proof saves no pause.
Both outcomes use the pausing command's deterministic id and read-back pattern;
both block work. Failed is allowed only from requested or pausing, with reason
`pause_timeout`. `bridge-deadline.ts` runs independently of connection, stop and
proof waits, including when there is no ready computer. It uses the saved request
time plus thirty seconds, capped by thirty seconds from the server's first
monotonic observation. Polls and reconnects share that observation. Clock changes
can shorten an observed limit but cannot extend it. A fresh store or server loses
that monotonic observation. It reads the original saved time and fails immediately
if the wall clock says the request has expired. If that clock moved backwards before
the new server's first observation, it can allow up to thirty more seconds. This is
a first-observation cap, not a guarantee across restarts with clock rollback. The worker reuses saved control facts
until the computer stream changes, but checks the deadline on every poll. Shutdown
stops the deadline checks. Only requested or pausing control starts a deadline task.
Each assistant has at most one such task. Removing a chat from discovery keeps its
active task until the request ends. Completion removes the task and its saved clock
observation. Assistants without pending control use only ordinary snapshot polling.

The proof path checks the same limit before root stop and after its reply. Pausing
and paused appends carry that limit into the event store's publish attempts and
retry waits. A queued append released at expiry cannot publish, even if the failure
append has not run yet. Conditional writes prevent a delayed proof from replacing
a saved failure. The store cannot withdraw a publish already sent to NATS. An append outage
keeps work denied and retries only the original deterministic failure transition.
Read-back and current saved status prevent duplicate failures after lost replies.
A deadline task logs `Takeover deadline check unavailable; work remains blocked`
once if reading or saving fails. It includes no request, receipt or upstream error
contents. Further attempts in that task do not repeat the warning.
Tests hold connections and proofs, move both clocks, race conditional writes, and
restart after an append outage or lost reply beyond the NATS duplicate window.
They also check unchanged terminal records and work/renewal refusal.
Approval cancellation, zero release of unadmitted reservations and row 1c refusal
auditing remain the next part. Native execution and writer requests stay off.
Writer access, leases and full recovery remain later work. The access
checks are unchanged.
`test/computers/control/bridge/bridge-gate.test.ts` covers refusals and lost append replies.
`supervisor-stop.test.ts` checks real executor children and restart denial.

## Reviewed child starts (P4-8 PR 7a, first part)

The [child request API](../../docs/api/group-chats.md#reviewed-child-requests) signs
reviewed choices and completes intent, creation and first input through separate commands.
Retried POSTs and the background worker recover missing creation and first input.
Saved failure events remain unbuilt. The bridge point-reads the parent intent before delivery or admission.
A saved intent holds all child work; an unavailable read also releases no work.
`test/conversations/children/requests/child-summon.test.ts` checks real NATS/PostgreSQL/OpenFGA recovery, expiry,
refused reviews, private status, replay and the delivery/admission hold. Live qualification: NOT RUN.

## Bounded saved integration facts (Part of #623)

GET `/api/org/integrations/:serverId/facts` returns the strict `integrationFactsSchema`.
[The facts route](src/integrations/facts.ts) checks the organisation session,
asks [Catalogue](../../libs/tools/catalogue/access/src/facts.ts) for saved evidence
within ten seconds, then checks current Owner/Admin membership once. Missing and foreign registrations return
the same fixed 404. Access loss during a held read returns 403 without facts. All replies
use `no-store`. Failed reads log a fixed message without the underlying error.

`installed` proves registration only, with its original event id, position and date.
`connected` reports the saved account mode, connection reference and catalogue check
date. `none` means no account required, never verified health. Personal/company account
verification is unavailable. `allowedFor` reuses the existing bounded grant reader,
returns at most 100 safe receipts and keeps membership status separate. Its total counts
saved grant rows, including revocations, not people with effective permission. Overflow
or projection lag makes the list incomplete and its total null; missing IAM receipts
remain Applying. The response omits names, endpoints and tool definitions.

`availability` is always unavailable with `requester_assistant_required`. Its policy
and publication fields report saved evidence, not live gateway health. Publication uses
`readPublication` and checks its Ready result against current event policy and expiry.
Read time is separate from the saved registration, catalogue and publication dates.
The GET appends nothing and performs no discovery, probe, credential read or tool call.
Replay rebuilds the same saved evidence; it does not refresh its observation dates.
Screen consumption and selected-pair explanation remain later work. Fresh-install
qualification: NOT RUN.

## Publication status reads (Part of #45)

GET `/api/org/integrations/:serverId/publication` reads the catalogue projection.
GET `/api/org/integrations/changes/:commandId` first preserves the existing typed
hosted-registration recovery. Otherwise it resolves the original publication or
withdrawal event and reads that server's current publication. A replacement returns
its current changeRef; it does not acknowledge the superseded command.
Both routes check current admin membership with `readActiveMember` and send `no-store`.
Reads perform no append, probe, delivery or retry. Missing projection access returns
Unknown. Rebuild the MCP catalogue before serving these reads on an existing installation.

## Models startup after recorded switch-on

After budget replay, `models-main.ts` reads `managedProviderCallsEnabled` within ten
seconds. An unreadable mode stops startup. Managed startup requires
`PROVIDER_SECRETS_DIR` and refuses any configured `MODEL_KEY_FILE`. It reads no
provider key until a checked call. Setting custody without a static key starts the
managed route before setup. Calls remain refused until recorded switch-on; that
process can continue after switch-on without a restart. Gateway configuration reloads
keep managed mode.
A legacy process checks switch-on each loop and exits non-zero when it appears;
its decision service already refuses legacy admission after that event.
`test/models/startup/models-managed.test.ts` covers the spawned process with real dependencies.
Its unreadable-mode test uses the operating system’s `mkfifo` utility to pause
startup at signing-file loading, after budget replay. It uses no timed sleep.
A legacy dev stack that still sets `MODEL_KEY_FILE` restarts models after switch-on.
A provider-only package starts with shared custody and needs no static key or mode
restart. Missing custody at call time refuses before reservation and provider contact.
Fresh-install qualification: NOT RUN.

## Original budget change receipts (P4-26 PR 1; Part of #108)

`GET /api/org/models/changes/:commandId` reads the existing silo budget stream.
It returns `status: appended` with `receipt` containing the original command/event
ids, sequence, time, complete ceiling payload and recorded stop status. Full receipts
require current Owner/Admin access. An active original caller who lost that role gets
only `{status: appended, commandId}`. Other members, removed callers and foreign
sessions are refused. History loads before the final read access check, without a
write fence. All replies use no-store. Missing or unavailable history stays unknown.
The route appends nothing and makes no model or provider call.

The stop status is `stopping` with `stopId`, or `not_recorded`. It never reports
termination completion. Existing stop policy remains unchanged; current main does
not record reductions above spent-plus-held money as stops.

`test/budgets/administration/spending.test.ts` covers lost HTTP replies, later edits/reservations,
concurrent edits, replay, restricted receipts, slow history, role loss, unrelated
chat activity and unavailable or lagging history. Fresh-install qualification: NOT RUN.

## Child recovery through activation (P4-8 PR 7g)

[Server](src/main.ts) starts [recovery](src/chat/children/child-recovery.ts) when chat
is configured and writes are enabled. It stops recovery before its
connections close. The conversations worker builds `childRequests`.
[Conversations](../../libs/conversations/children/recovery/src/recover-child-requests.ts)
reads up to 32 candidates in saved order with Server's read-only PostgreSQL account.
Server waits one second between pages. It extends the pause to at most 30 seconds
when the outcome is uncertain. A full page continues the scan after the last
position. A shorter page restarts it. A confirmed refusal stops the current
attempt and records one failure. Uncertain outcomes and requests waiting for
permission changes stay queued.
Conversations reads the original parent event and takes the command values
from it. The commands verify the child, copied text, original joins and current access. Conversation
history stays outside the short access check. Errors use fixed log messages without
source text. The bridge hold remains unchanged.

The v4 index retains saved first inputs until a matching activation arrives. Recovery derives
its attempt from parent history and uses `activateRequestedChild` to check the saved input.
It records proven activation refusals with the existing safe reasons. Before saving a refusal,
it rereads the child and leaves any observed activation queued for reconciliation instead.
An index row proves neither current access nor absence of execution. Ambiguous appends,
IAM lag and outages remain queued. Rebuilding the index runs no commands; activation
removes the candidate so later scans stop reading it. Tests cover crashes before and after
append, lost replies beyond broker deduplication, two workers, restart and retained holds.

Ops runs the durable handlers. Server calls `recoverPage` in
`@opencrane/conversations-children-recovery`. Recovery stops at activation.
It does not set a spending limit or send work to a computer.
`test/conversations/children/recovery/child-recovery.test.ts` covers crashes, competing workers, changed index records,
replay and access refusals with disposable NATS, PostgreSQL and OpenFGA.
`test/conversations/children/requests/child-summon.test.ts` checks the bridge hold after background recovery.
Fresh-install qualification: NOT RUN.

## Shared memory reference fold

Chat summaries and recall delivery import `foldMemoryContext` from `@opencrane/memory-recorded-facts/memory-context-fold`.
The models decision service uses that same fold before model, tool and recall dispatch.
The [dispatch contract](../../libs/models/README.robot.md#loaded-memory-before-dispatch-p4-15-pr-2d-part-of-97)
describes incremental scope checks and event-only revision validation.
`chat/credentials/turn-credentials.ts` calls the same check before signing and before releasing a
turn pass, including repeated `agent.turn_started` reports. It loads chat, computer
and scope history before starting one two-second authority check. Later confirmations
read only new rows and reject memory additions or ended context during signing.
Only access streams enter the authority fence. It always watches the requester and
assistant, including on turns without memory. Missing IAM configuration refuses
loaded references; turns without references still read no scope stream.
A memory refusal returns only `memory_context_unavailable`, with no token or context.
It appends no memory evidence and does not close the computer turn or stop its process.

`test/memory/dispatch/renewal` covers renewal after correction, forgetting, requester
and assistant read/MCP revocation, changes during signing, expiry at release, valid
renewal, no-reference renewal, access removal during the final activity check and
cold replay with a forgotten dependency. Barriers also revoke assistant memory-read
access and requester MCP access during the last scope-position read of a repeated
turn-start report, even when that position stays unchanged. Both return only the fixed refusal, with no token or context.
Further tests cover terminal evidence during signing, the original deadline across
signing and errors during memory preparation. Accounting tests cover duplicate
references, equal ids in different scopes, scope positions and limits, initial input
arriving twice or after recall, reused dispatches, late loads and reference limits.
Changing a returned value must also leave the saved accounting unchanged.
Remaining row 2 work: correction target proofs and agent correct/forget contracts.
Output invalidation and process interruption belong to row 3. Native memory admission
remains disabled. Fresh-install qualification: NOT RUN.

## Saved budget stop socket notifications (P3-14 PR 7b, first part; Part of #55)

After projecting a saved budget `agent.turn_stop_requested`, `/ws` sends the
ordinary event and a typed `budget_stop` notification at the same position.
It checks the original human message's visibility before sending either frame.
The notification contains only the conversation and original turn references,
position and projection generation. GET remains the authoritative stop reader.
The existing access poll checks membership during slow row loading and again
before delivery. Each page's content reads share a ten-second limit, including
the initial position read and the original human message lookup. Expiry closes
the socket with code 1013 so the client can recover through GET. Late query
results send no frames. These reads finish before the final access check starts.
No bridge delivery, authority helper or business event changes here.

`test/budgets/stops/budget-stop-socket.test.ts` uses real NATS, PostgreSQL, OpenFGA, sockets and
a recording gateway upstream. It checks requester/participant delivery, hidden
history, removal during loading, slow reads, unrelated activity, reconnect,
duplicate handler delivery, projection rebuild and unavailable data. It also holds
the original-turn lookup past ten seconds and checks that no late frames arrive.
Further tests check non-human authors, missing turn ids, unnecessary lookups
and invalid outbound frames. GET and replay leave the event log unchanged and
send no upstream requests.
The protocol contract is in [the shared library](../../libs/protocol/chat/feed/README.robot.md).
Call-status references are included in the saved GET reply described above.
Fresh-install qualification is NOT RUN. These socket tests do not prove browser
behaviour; they prove that a held server read sends no late frame.

## Saved approval dates and cancellation reasons

The [approval API](../../docs/api/approvals.md) defines the optional UTC fields,
first-use retention and dated permit list. Dates come from approval event envelopes,
not read tables or the read clock. `approval.cancelled` has its own strict schema
with an optional `cancelReason`; old events still parse without one. Expiry uses
`approval.expired` and has no cancellation reason. Reads preserve unknown outcomes.

`apps/server/test/tools/approvals/decisions/approvals.test.ts` checks access, restart and audit replay.
The suites in `apps/server/test/tools/approvals/decisions` check retry evidence,
UTC dates and recorded cancellation reasons, including older cancellations.
The reader recognises direct requester/assistant tool-grant revocations only.
Other access refusals do not invent cancellation evidence. A missing turn and
clock-only catalogue expiry still cancel without a reason. UI, native consent,
retry delivery and fresh-install qualification remain outside this change.

## Hosted image check requests (P3-6 PR 4c; Part of #47)

`POST /api/org/integrations/:serverId/checks` requires same-origin session access,
current Owner/Admin membership and applied OpenFGA admin permission. The strict input
contains commandId, expectedSequence, registrationRevision, attemptId, imageDigest
and platform. registrationRevision is the original registration event position;
expectedSequence is the latest position in that server stream. Registration queues
attempt 1. The first explicit request therefore names attempt 2 after a failed or
expired result. Later requests advance by exactly one. Pending, unavailable and
unknown evidence cannot be bypassed, including a failure mixed with an unavailable check.

A successful reply is HTTP 202 with status appended, serverId, changeRef, attemptId
and sequence. It confirms only a saved request. Repeating the same command and payload
with current access returns that original receipt, including after a lost reply or
later result. Changed payloads or actors conflict (409). Unknown, remote and foreign
servers return 404. Invalid inputs return 400; lost acknowledgements return 503 and
can be recovered by repeating the exact request. History has its own ten-second
read deadline before the short access check. Conditional append rejects a replaced
registration or moved sequence; membership changes are checked again before append.

Storage, short-lived leases and authorised hash-checked evidence GET remain for 4d.
No fetch, scan, image execution, discovery or dispatch is enabled. Fresh-install
qualification: NOT RUN.

## Personal memory correction HTTP

`POST /api/memory/:scopeId/facts/:memoryId/correct` takes `commandId`, `expectedRevision`,
`text`, `kind`, `pinned` and `expiresAt`. All fields are required. Only the active person's
own person-scope facts can be corrected. Saved sources and dependencies stay unchanged.
Group and notes correction, screens and MCP correction remain unavailable.
Scopes expose `canCorrect`; detail checks the current revision, expiry, saved dependencies
and their keys through `memoryReferences.current`, as POST does. These content reads have
their own ten-second deadline and run outside the write authority check. Each accepted correction
records one `memory.corrected` event and requests the existing old-key and dependent cleanup.
The changes GET returns the accepted revision, audience and time, current `contentStatus`,
plus `cleanupStatus`: pending, unavailable or completed. Completion adds `completedAt`.
Receipts have no text, ciphertext or key reference. Every HTTP reply uses no-store.
Full history loads before the two-second authority check. The command lock and a short
fact lock protect revision preparation. Text-free command and fact reservations survive
restart. An uncertain reservation blocks a new candidate until history disproves its append;
recovery never resends. A refused candidate key stays reusable by a new checked command.
Failed command records prevent the original command from being sent again.
Recovery and a later checked correction remove an unpublished temporary key only for
that revision, under the fact lock. They leave published keys and destruction markers alone.
Recovery scans fact reservations even if their command record is gone. Saved commands
and proven failures release the reservation; uncertain appends keep it. An accepted or
recovered forget removes its fact reservation under the same fact lock.
The interrupted-provisioning tests use a filesystem stub for every key of the tested fact.
They cover recovery and a later command, and require the corrected fact to remain readable.
`test/memory/facts/correction.test.ts` covers HTTP, competing changes, restart and candidate custody with real
NATS, PostgreSQL and OpenFGA. Existing ops tests cover cleanup and replay.
Fresh-install qualification: NOT RUN.

## Spending choice validation

The existing POST `/api/org/models` sends its signed command to `configureBudget`.
New commands now validate saved groups, shared assistants and the chosen default
payer before checking current caller access. The budget integration tests use the
production startup payer, `installation-default`, without creating a team for it.
Other valid group and shared-assistant cases seed their actual records.
Personal-assistant caps are refused. Exact saved retries retain their original receipts.

Spending choice refusals pass from the models process through POST `/api/org/models`
as HTTP 422 with `{"status":"refused","reason":"spending_choice_unavailable"}`.
No budget event is appended. Lost Owner/Admin access still returns 403.
The Chromium integration check sends an unknown default payer, checks the fixed
refusal and retained ceiling, corrects the payer and saves the same typed ceiling.

### Named spending choices

`GET /api/org/models/scope-choices?kind=paying_group|assistant&after=…&limit=…`
passes the validated query to [Budgets](../../libs/budgets/choices/src/budget-choices.ts).
Server checks the session and silo before loading. It checks current administrator
access after the read settles, including a failed or expired read.
Budgets reads 20 candidates by default, at most 50,
plus one candidate to decide whether another page exists. `next` is the last examined
opaque id; pass it as `after`. Filtering can leave a short or empty page with a continuation.
No total is returned. Only existing groups and active, non-retired shared assistants appear.
The installation payer is not invented as a group. Personal choices remain unavailable.

Each row has `id`, `displayName`, the resource stream's `sequence`, and `cap`.
A cap is `set` with safe integer `ceilingCents`, `not_configured`, or `unavailable`.
Zero remains a set cap. Budget failures or stale budget state yield unavailable caps.
Missing or lagging directory checkpoints return `status: applying`, never a complete empty list.
Budgets checks the same resources before listing a choice or saving a limit. It reads compact
summaries of the group, assistant and computer streams within a ten-second deadline.
Cold reads catch up incrementally; later reads start after the last saved position.
Each summary kind retains at most 64 streams and 2 MiB. A partial cold read keeps its
progress for a later request. Ordinary turn and membership history has no event-count cap.
No wildcard stream is scanned. Each PostgreSQL read gets a statement timeout for the
remaining request time; waiting for a pooled connection also observes that deadline.
After loading, it checks event-log Owner/Admin membership and OpenFGA once.
Reads have no authority fence, append no events, use fixed refusals and always send `no-store`.

`test/budgets/admission/budget-choices.test.ts` covers real NATS/PostgreSQL/OpenFGA paging, resource revisions,
caps, lag, access refusal, IAM outage and changes during a blocked load. It also checks
an assistant with 1,001 computer events, stored colon ids, 201-character group names,
continuation, and locked candidate, checkpoint and budget tables. A timed-out read still
checks caller access. Save-command id validation stays unchanged; older stored ids can
be displayed and paged even when the command API cannot accept them.
Screens, accounting indexes and fresh-install qualification remain outside this change.

## Shared remote transport

The server imports `remoteRequest` from `@opencrane/tools-discovery/remote` for discovery and listing.
It uses [Isolation](../../libs/isolation/network/https/src/remote-https.ts) for DNS checks and
TLS to the checked address, with the same
4 MiB discovery reply bound. Published tool calls use the same exchange with the
[models contract](../../libs/tools/mcp/sender/README.robot.md#published-remote-https-calls-part-of-45).

## Saved child start refusals (P4-8 PR 7c, part of #90)

A saved failure stops recovery and repeated starts until a retry is accepted. It is checked before
any new child write. Failed status is requester-only and absent from feeds and history.
Participation reads establish the join receipt before interpreting a permission denial.
If access was not yet applied at that point, recovery retries without saving a failure.
Member and parent removal checks still run after permission replies. The barrier test in
`test/conversations/children/recovery/child-recovery.test.ts` pauses a denied permission reply while child creation is
applied, then checks that recovery saves the first input once and no failure.
Unchanged joins need only one receipt read. That file
also checks unavailable append/key reads, hidden failed status, the exact indexed attempt
and deletion of completed rows.
The [retry API](../../docs/api/group-chats.md#reviewed-child-requests) permits three attempts.
`test/conversations/children/recovery/child-retry.test.ts` checks saved receipts, concurrent retry ids, lost replies beyond
deduplication expiry, current access, later failures, missing input and index rebuild.
Failure recording checks the worker's original attempt before saving, so an old worker
cannot fail a later retry. The conversations worker rebuilds `child-requests-v4`.
Closure found in the parent history is reported only after current requester access
and source visibility pass. A removed requester receives the same status and body
for a closed parent as for an unknown request. Authorised callers still get 409.
The retry tests delay each complete parent history read by more than two seconds,
then require a successful write. Each history has its own ten-second limit; neither
uses the two-second authority deadline.
`test/conversations/children/recovery/child-failure.test.ts` checks saved failure and retry identities and validates
the saved schemas again. The projection, event and protocol packages test their own
retry validation. Tests also cover receipt recovery after a later failure and reject
changed source, audience and spending fields in retry input.
Activation, root allocation and bridge release are not built. Fresh-install qualification: NOT RUN.

## Private Memory installation check

[The reader](src/qualification/reader.ts) supplies a supervised probe to
[Isolation](../../libs/isolation/qualification/src/deployment.ts) for both
personal tool requests and the current budget leader. The collector uses the
same [launcher](src/qualification/container-process.ts). Keep
[supervisor.mjs](src/qualification/supervisor.mjs) beside it in the image.
The launcher reads that file as source for Docker exec. The administrator chooses
the container and command. Never pass either from an assistant request.
Pass the container ID, command arguments, input text and a response schema to
`runInContainer`. A successful exit still requires valid JSON and a matching
reply. The function returns the schema's output or rejects the request.
See [the process limits](../../libs/isolation/README.robot.md#container-checks)
and [the collector](../../scripts/private-memory-qualification/README.robot.md).

## Models relay startup (Part of #61)

Inside the budget leader lock, `models-main.ts` asks Agent Gateway to start relays
once and passes the returned registry to the private listeners.
The [gateway listener](../agent-gateway/src/relay-listener.ts)
binds an ephemeral port on `127.0.0.1` only after final confirmation. The registry
keeps the port reserved until expiry even when a connection closes early.
A bind failure records one failure and prevents a second use of the permit.
The library owns the private evidence directory, retained
receipt checks and bounded shutdown. The process supplies `egressDecisionUrl` and the
signing service to enable supervised HTTPS requests from the computer bridge.
Organisation settings control the optional domain list. General worker networking
remains off. The [models contract](../../libs/models/README.robot.md#relay-startup-and-revocation-checks-part-of-61)
records the closure checks and the remaining outage-watchdog and crash-recovery work.

## Memory-bearing reports (P4-15 PR 3a; Part of #97)

`chat/reports/reports.ts` reads `readChatFacts` before hashing or saving report content.
For personal assistants in personal chats, Memory does not prevent saved reply text,
command results or checked file publication. The server derives this choice from
the saved conversation and assistant, using `sessionConfiguration`.
Shared and routine contexts, including prepared, invalidated and ended context, refuse
reports carrying `text`, `commandDigest` or artifacts. The fixed `ReportRejected` message is
`Memory-bearing report content refused`. The bridge handles ordinary output through
the text-free unavailable path below. Other refusals still close with code 1008
and stop the watcher retrying that report.
Duplicate reports receive the same check before saved digest comparison.
Text-free loss and completion reports keep their existing acknowledgements and replay.

A competing memory append makes the report's conditional append conflict. Reloading
checks the new evidence before another hash or save attempt. An uncertain append
is never repeated automatically. For shared and routine turns, prose prepared before a competing recall
is not saved when recall wins the append.
`privateContext` in `@opencrane/conversations-context/private` finds turns with Memory before reading replies.
It excludes replies saved before the first recall too, while preserving human records
and the existing behaviour for turns without memory.

`test/memory/reports/memory-reports.test.ts` uses the same real gateway, preparation and service fixture
as the memory MCP and dispatch tests. It covers report types, batches, conflicting
evidence, prepared and closed states, lost acknowledgements, two-requester reconstruction
and cold replay. Admission remains disabled. Volatile delivery, live invalidation and
native forwarding are later work. Native recall qualification: NOT RUN.

### Unavailable private bridge output (P4-15 PR 3b, first part)

`recordBridgeReports` catches only the memory-content refusal from `recordReports`.
It accepts message deltas, completed messages and reasoning summaries as lost output.
It constructs `agent.output_lost` reports with only the checked conversation, turn,
assistant and report sequence fields. No original text, message id, thread id or
requester claim enters the replacement hash. Direct report writers still refuse content.
Text hidden on status reports and command hashes remain permanently refused.

Each replacement uses the existing conditional append, sequence check and saved receipt.
Queued batches save one loss per original sequence before acknowledging every sequence.
A partly saved batch or lost acknowledgement reconciles through those receipts. Repeated
private bytes are discarded even when their text differs; no content hash is kept for
comparison. An uncertain append sends no acknowledgement. Accepted queued reports finish
after socket closure, and their ordinary queue cleanup still runs.

The existing subscription and renderer receive only unavailable status. No new event or
API field is added. Requester-bound RAM delivery, release-time reference/access checks,
browser generation clearing and per-turn subscriber capacity refusal remain later work.
This first split does not release private bytes or enable memory admission.
`test/memory/context/memory-bridge-loss.test.ts` covers real bridge sockets, duplicate/uncertain saves,
prepared/loaded/terminal evidence, closed sockets, queued batches, cold history and
PostgreSQL replay. It preserves human messages and a second requester's memory-free reply.

## Streamed reply batches

The bridge combines only adjacent queued `agent.message_delta` reports with identical
turn, chat, assistant, requester, thread, message and execution details. It keeps the
64-report, 1 MiB and 64-chat queue limits, and limits combined text to 128,000 characters.
There is no timer waiting for a batch. Starts, completions, tools and legacy reports
stay separate. One conditional append saves bounded combined prose and each original
sequence and digest. Only then does the bridge acknowledge every included report.
Replay checks original digests even when it arrives in different groups. After an
append, the server checks every original against saved receipts before acknowledging
it. A concurrent writer can save the same final report with different earlier text;
that mismatch is refused. Receipts saved across separate events remain valid.
A definite
append conflict reloads history within ten seconds; uncertain writes are not resubmitted.
Stop waits only for report appends already running, then holds new report appends
until its history and access checks and single conditional append finish. This
priority is local to the server process; conditional appends still decide conflicts.
The separate Stop poll sends manual requests as well as spending Stops, without
waiting for ordinary turn or file delivery.
Access, turn admission, reservations and memory checks keep their existing paths.
`bridge-throughput.test.ts` drives 2,700 reports through a real socket and NATS,
checks a competing Stop append, replay identity and recovered text.

## Published tool access qualification

`test/tools/integrations/integration-access-gateway.test.ts` uses disposable NATS, PostgreSQL and
OpenFGA, pinned agentgateway 1.5.0 and a recording local HTTPS server. It reviews
and publishes the saved catalogue, then waits for the configuration worker's
live acknowledgement. Grant and group commands use the product HTTP routes.
Their original content and IAM receipts must be current before the control call.

The matrix checks person-only, assistant-only and team-only refusal, then exactly
one unchanged call with both grant sides. A team supplies the person's side only.
It pauses IAM application after person, assistant or team grant revocation and
after team membership removal. Both fresh calls and calls held after their saved
start must refuse within two seconds without another upstream connection or byte.
Leaving and rejoining a team cannot restore its revoked grant. A separately given
direct grant survives applied team membership removal. A revoked grant given again
stays refused while its original IAM receipt is Applying. It permits exactly one
call through the generated gateway route once both original receipts are current.

The tests distinguish the saved admission decision, dispatch start and checked
remote reply. They also check an unchanged catalogue refresh, unrelated chat
output, stale catalogue refusal and an IAM outage after a saved start. Every
Allow-mode refusal fixture first sends a successful control through the same published
route. The Ask-mode case approves a call, pauses IAM after its saved start and checks
that the refusal opens no connection and sends no bytes. After IAM recovers, the
requester can enable one retry. A second retry command conflicts, two competing
calls send exactly once, a later call refuses, and no money reservation is saved.
No model calls or dev stack are used. Fresh-install qualification remains NOT RUN.

Initial branch checks, 22 October 2026: PASS — the 11-case matrix twice; the combined
470-test run with integration-access, remote-catalogue-dispatch and the unchanged
event security suite; typecheck; event catalogue; Knip; changelog check. All ran
under `nice -n 10` with disposable services and a supplied `PG_TEST_URL`.
The test-first baseline passed ten matrix cases and failed the final-send IAM
outage case with 200 instead of 403. FAIL — the extra selected MCP dispatch run
passed 33 cases but `lost_start` exceeded its existing ten-second cleanup limit.
That failure was not rerun or treated as an approved flake. No assertion or timeout
in that existing suite was changed. The disposable database was removed with its volume.

### Approval recovery and restored grants: own checks

22 October 2026, source `dac6cfce5`, following failing-test commit `811248b0e`.
These were local test fixtures, not a fresh installation. They used the supplied
`PG_TEST_URL`, disposable NATS and OpenFGA, the pinned gateway and local HTTPS.
Every test command used `nice -n 10` and one worker.

- Expected FAIL: the first regression reproduced missing non-dispatch evidence and
  `canRetry: false` after IAM recovered. The event schema rejected the new evidence.
- PASS: the complete 13-case gateway matrix and both event-schema cases in two
  isolated runs. The second run also passed all 438 unchanged event security tests:
  15 tests in the first run and 453 in the second.
- PASS: the changed MCP refusal case in the broad run and again in the isolated
  six-case run. The latter also passed both lost-start cases and all three stopped-turn
  recovery cases, with no changed assertion or timeout.
- FAIL: the broad MCP run passed 172 of 173 tests. The unchanged stopped-turn recovery
  case for a refused MCP pass exceeded 30 seconds. It passed in 6.8 seconds in the
  later isolated run; the earlier full-file result remains FAIL.
- FAIL, then fixed: the first matrix run exposed a receipt helper that accepted
  Vitest's polling argument as its expected state. Binding the expected boolean
  before polling fixed that helper. An overlapping typecheck found the same mistake.
- FAIL: the next concurrent matrix run had two successful-control calls return 403
  and an IAM refusal take 2.43 seconds against the two-second assertion. Lint was
  paused and the stale typecheck was stopped before the isolated runs above.
- NOT RUN: the full root suite and fresh-install journeys.

The isolated commands selected `integration-access-gateway.test.ts` and
`remote-dispatch.test.ts`; the second also selected `security-rules.test.ts`.
The broader command selected all of `mcp-dispatch.test.ts`. Its isolated follow-up
selected `watch_final`, `lost_start` and `keeps a stopped free turn from model sends
after recovery`. Local logs use `/tmp/tools-access-gateway-fix-`: `red-approval.log`,
`isolated-1.log`, `isolated-2.log`, `dispatch-1.log` and `dispatch-isolated.log`.

The mechanical follow-up `37d586f15` splits refusal recording into named helpers
and gives the test's saved events an explicit type. This fixes the two complexity
errors from the first full lint and the event-array error from typecheck.
PASS: the 15 gateway/schema tests again on this source, then all 12 selected MCP
start-refusal and lost-start checks. Logs are `final-regressions.log` and
`final-dispatch.log` under the same prefix. The helper extraction changes no check,
assertion or deadline.

PASS on `37d586f15`: full `npm run lint` (including Knip and changelog validation),
full `npm run typecheck`, and `npm run check:events` (149 matching types).
Lint used `NODE_OPTIONS=--max-old-space-size=8192` and reported zero errors with
24 existing length warnings. All commands used `nice -n 10`. Logs are
`lint-final.log`, `typecheck-clean.log` and `events-final.log` under the same prefix.

The shared `origin/main` advanced to `2dc248199` during validation. The final
rebase completed without conflicts. Comparing the full feature patch before and
after rebase with `cmp` confirmed identical bytes. That main commit changes only
frontend code, its browser journey and related documentation; the backend code
used by the tests above is unchanged.
PASS after rebase: ESLint on the changed frontend files, all web typechecks,
dependency checks, Knip, documentation and links, fixture boundaries, licence
checks, changelog validation and the event catalogue. The upstream browser journey
script retains its existing ESLint exclusion. Logs use
`/tmp/tools-access-gateway-rebase-`: `lint-code.log`, `web-typecheck.log` and `gates.log`.

## Shared test ports

The nine former `freePort` copies now use `@opencrane/nats-broker-fixture`.
Each Vitest worker uses 200 ports, starting at `20000 + VITEST_POOL_ID * 200`.
Workers 0 to 24 are supported. The helper skips `EADDRINUSE` and stops after
200 attempts. This keeps ports below 25000, away from the secondary dev stacks
at 25100 and 25200 and the Linux outgoing range starting at 32768.
Separate test runs can share worker ids, so listeners are checked before use.

Provider tests retry gateway startup at most twice after a port conflict. Each
retry updates the provider check URL to use the replacement gateway port.

## Server guide text retained during the documentation update

The server reads file lists from saved read tables before checking newer events.
Old messages do not need replay just to find out whether uploads are ready.
File lists return a waiting response while their table catches up with a saved
upload. The website checks again before showing the upload as ready. Other chat
activity does not hold up the list.

Remote tool grant reads show a person's membership separately from their saved
grant. A departed person keeps their grant history and cannot use tools.

When a chat closes, the back end ends waiting requests and asks the computer to
stop work already under way. It keeps checking saved events after a restart and
can repair a missing record that says a computer turn ended. Other chats on the
same computer continue. This also works for older closes saved with chat
participation. If a shared computer reports a start after cleanup ended the
request, the server records a refusal tied to that turn and accepts its failure.

The server sends spending changes to the models process. It checks each chosen
group and shared assistant before saving. Personal assistants cannot receive a
new cap. The saved installation payer needs no group record. An unavailable
choice asks the admin to correct the editor; lost admin access still clears the
page. Owners and admins can read small pages of named groups and active shared
assistants. Each choice includes its saved revision and whether a cap is set,
absent or unavailable. The server checks current access after loading the page.

The back end reads unfinished child requests from a table kept by the
conversations worker. It checks each saved request and current access before
continuing the child. A proven refusal is saved and stops recovery. Only the
requester can read its status. Temporary access outages remain queued. Failed
requests cannot be retried yet.

Closed chats keep displayed output as it stood when the chat closed. Later
assistant reports, decisions, tool dispatches, child publications and agent or
system posts remain saved, but do not appear in history or live updates. Human
posts remain visible. Saved human posts remain readable. The list keeps showing
closed. History checks current participation after loading, before opening the
saved text.

Record a budget refusal before telling the computer that a chat turn cannot
start. The member sees the saved spending notice even when no model call was
made. Reconnecting recovers the notice from the saved refusal if the computer
restarted before the notice was saved.

The models process follows the recorded switch-on when choosing how to call a
provider. After switch-on it uses the checked call's saved provider key. A
leftover fallback key setting stops startup. Configuration reloads keep the
same mode.

The server asks the root supervisor to stop executors after the computer accepts
a signed work gate. It saves pausing after checking both receipts, then saves
paused only when the current bridge and root supervisor both prove quiet. This
grants no control.

Personal memory writes refuse access withdrawn before the fact is saved,
including a removed write grant or a disabled assistant. They keep the original
access time limit.

When a closed shared chat refuses a delayed turn, the server accepts the
computer's matching failure report. The turn stays closed and other chats keep
their connection. Reports containing output still need a saved, admitted turn.

Members can review a saved child answer and publish its text to the parent chat.
They can also publish a saved reply from a running turn or write an interim
update. The entry credits the person who publishes it. Files are unavailable.
Publication refuses an answer if its turn fails or its output is lost before the
parent entry is saved. Unrelated child messages still allow publication.

Owners and admins receive a member directory and current management flags for
active people. An ordinary member receives only a small header for one person.

The provider list reports when model access routes are available. Those routes
let admins read and change grants for people, groups and assistants. Provider
requests report when saved membership or ownership is still being applied. A
caller can wait briefly and repeat the same command id after that reply.
Provider dependency previews page safe binding metadata and validate explicit
choices without an append. Existing routines block completeness because they
have no saved model binding. A routine created during preparation also blocks
the proposal. Replacements require a configured payer and positive spending
limits. Candidate checks stop at 200 steps or ten seconds.

The chat connection notifies authorised readers when a spending stop is saved
for an original request they can see. A status read supplies the saved reason
and work state, including after reconnect. The notice carries no spending
amounts. If loading an update takes more than ten seconds, the connection
closes so the client can reconnect and read the saved status.

[Budget stops](../../libs/budgets/stops/src/pending-budget-stops.ts) selects
the first saved spending stop for each unfinished turn.
The [bridge](src/chat/budgets/bridge-budget-stops.ts) sends it before files, new work or approval
replies for that turn. It checks for new stops after waiting for a connection or
preparing work, then reads again immediately before sending a turn. It repeats
an unfinished stop after a lost message or reconnection. Work stopped by a
spending limit stays stopped when that limit rises. Other turns on the same
computer can continue. While a chat's stop check is unfinished, delivery waits
for that chat and keeps other chats moving. Receiving a file receipt does not
start the same check again.

Owners and admins can request publication of an exact reviewed tool list. The
request alone does not enable calls. Tool access explanations show why a person
and their assistant have access. Members can read their own explanation for
servers they can access. Owners and admins can read others. Guessed private
servers and tools receive the same refusal. Missing-grant replies contain
permission reasons only. Missing account support and unavailable permission
checks have separate reasons. These reads explain saved access. They do not
approve or start a tool call.

Member access and departure reviews use indexed stream names to read saved
grants, groups and assistants. Removed access stays incomplete until permission
receipts arrive. Reviews stop above 100 groups or 500 distinct people. After an
upgrade, reviews stay incomplete until the inventory index has been rebuilt.
Reviews use indexed history changes and report incomplete results when new
streams have not been checked. Unrelated read receipts do not require reading
the event log.

## Takeover timeout checks, 23 October 2026

These are local checks with disposable NATS, OpenFGA and PostgreSQL 17.6 fixtures,
not a fresh installation. Test commands use `nice -n 10`, one worker and
`PG_TEST_URL=postgres://postgres:test-only@127.0.0.1:55799/postgres`.

- Expected FAIL: releasing the queued pause append first at thirty seconds saved
  paused instead of failed. The test was committed before the append fix.
- Expected FAIL: forgotten assistants kept polling after completion; timeout append
  outages produced no warning; an observation could remain after a request ended
  before its watcher started. Each regression was committed before its fix.
- PASS: nine separate guard removals caused assertion failures. These covered the
  first-observation cap, invalid dates, cached history, shutdown after a read,
  polling sleep, observation removal, terminal phases, single-watcher registration
  and expiry before root stop. Each guard was restored after its check.
- PASS: 640 tests across bridge-control, bridge-gate, bridge-deadline, bridge-pausing,
  bridge-replay and the unchanged event security tests, before the final observation
  cleanup.
- PASS: all 126 tests in the three changed test files twice on `ca1c12f47`.
  Both runs used one worker. The later cleanup edit only names the map before
  deleting its entry; it changes no condition or deadline. All ten deadline tests
  and targeted lint passed again after that readability edit.
- PASS: repository typecheck, the repeated server typecheck after correcting the
  shared test helper, and the event catalogue check with 149 matching types.
- PASS: full lint, including Knip, dependency checks, Markdown, links, fixture and
  licence checks, and changelog validation. ESLint reported zero errors and 24
  existing warnings about long functions.
- PASS: the completed rebase onto `58d781331`. Comparing the feature patch before
  and after the second rebase found identical bytes. Main's manual Stop test and
  `suspendComputer` import are preserved.
- FAIL, then corrected: the first focused guard run had two fixture errors. The
  first lint found three test-helper errors. The first server typecheck after that
  helper change needed a check that the recorded context was a Map. Assertions and
  production checks were not relaxed.
- NOT RUN: the full root suite and fresh-install qualification.

The tests with adjusted clocks simulate append outages. They do not establish shutdown
bounds during a real read outage or already blocked connection work.
Local logs use `/tmp/p3-17-pr2h-`: `red-race.log`, `red-retire.log`, `red-log.log`,
`red-finished.log`, `mutations.log`, `tests-1.log`, `typecheck.log`,
`typecheck-server-corrected.log`, `events.log`, `lint-final.log`, `tests-2.log`
`tests-3.log`, `deadline-last.log` and `lint-last.log`.
The disposable PostgreSQL container and its volume were removed after the checks.

## Exact clock values in timeout tests, 23 October 2026

The test clock starts at an integer millisecond value. This keeps subtraction
exact for the strict thirty-second boundary checks. Production code is unchanged.
A temporary fractional start of `2768.001` reproduced the failure with
`30000.000000000004` instead of `30000`; the temporary change was removed.

Own checks after rebasing onto `9a885e7f9`:

- PASS: the future-time and clock-rollback test passed 50 consecutive separate runs.
  Its exact assertions still require 30,000 ms, 1 ms and 0 ms at the same boundaries.
- PASS: all 126 tests in `bridge-control`, `bridge-gate` and `bridge-deadline`
  passed twice with one worker and the requested local PostgreSQL URL.
- PASS: typecheck, event catalogue, Knip and changelog checks.
- FAIL then fixed: full lint found a missing blank line between retained notes
  after the rebase. Code, dependency and unused-code checks had passed.
- PASS: documentation, local links, fixtures, package licences and changelog lint
  after the blank-line fix. All stages of the lint command have now passed.

Every check used `nice -n 10`. Logs use `/tmp/p3-17-pr2h-clock-fix`, including
`repeat-1.log` through `repeat-50.log` in the directory of that name.
Full root suite and fresh-install qualification: NOT RUN. The PR remains a draft.

## Checked child activation, first part

`@opencrane/conversations-children-requests/activation` exports `activateRequestedChild(options, memberId, input, attempt)`.
The input uses the existing child-request shape and must match the original request id.
It reuses `checkedChildInput` for history, saved creation/input and current access checks.
Both histories load before the two-second write check. A final incremental parent read
refuses a newly saved failure, retry or legacy close; small access streams detect removal
and modern closure. The append retains the original deadline and expects the child's
last position. Every transport retry runs the same access and parent-attempt check.
The source-derived activation id is stable across attempts and replicas.
Retries verify the full saved binding and return its original row, beyond broker deduplication.

The event store records the global log position before each final check and requires
that position when publishing. A change saved between the check and publish refuses
the append. Later root allocation and first start must check access, attempt and closure again.
IAM and storage
uncertainty throw without saving a failure or claiming activation. The recovery worker calls
this command after saving or finding the first input. `childRequestHeld` and production
start gates remain intact.
First-start recovery and fresh-install qualification remain unfinished.

Failure recording loads child history before append and checks later records during
every publish attempt. It refuses an existing activation. The event store's global
position check also prevents an activation between that read and the failure publish.
The failure still requires the checked parent position, so a changed attempt also refuses it.
Conflicts and uncertain writes remain queued for another recovery pass.

### Checked child root allocation

[`@opencrane/conversations-children-requests/root`](../../libs/conversations/children/requests/src/child-root.ts)
provides `allocateChildRoot(options, actor, memberId, input, attempt, selected)`.
It shares `checkedChildActivation` with activation and requires an existing exact saved record.
The request, creation, first input and current attempt supply the requester, child,
first-turn id, assistant, payer and reviewed cents. The internal caller supplies the
restricted thread, computer and generation from trusted preparation. There is no HTTP
caller and the selection input has no model field. The computer summary must confirm
the exact ready computer and generation, with no pending control or thread belonging
to another turn. `providerTurnAdmission` supplies the saved provider/model choice.
Only disabled managed calls use the ordinary `modelForTask` fallback; draining mode
and paused or missing enabled choices refuse. Provider and computer history loads
before `checkedChildActivation` starts the access check, including when preparation
fails. Every allocation attempt confirms the provider mode and binding revision, and
the computer stream position, within the original deadline.
Model grants are checked with the existing authority helper and already loaded child
history. Only small access streams are watched. The original two-second check reaches
the actor queue and every publish attempt, with its unchanged absolute deadline;
incremental parent/child reads also refuse failure, retry and legacy closure while queued.
The event store checks the global log position across each access check and publish.
Access changes saved during a failed publish are checked before the next attempt.

The first-call bound uses `reservationCents` with the full supported context and the
server's 2,000-token output cap. It never reduces the reviewed allowance to fit capacity.
One budget append records the root; allocation creates no hold, turn, pass or send.
Retries retain the saved root, including its stop. The hold and start gates are unchanged;
recovery calls activation but never allocation. Tests cover allocation, refusals, queued
revocation, lost replies,
actor restart, projection replay and held delivery after allocation.
`test/conversations/children/activation/child-root-preparation.test.ts` covers two saved model prices, ignored caller
model overrides, invalid computers and threads, paused or missing choices, preparation
changes while queued and during real transport retries, and slow history loading.
This preparation supplies the first-start hand-off below. Fresh-install qualification
remains unfinished.

### Saved first child start

An activated child's first input may reach the computer only when the models decision
service is configured. The computer prepares a restricted thread and saves its start report
through the ordinary bridge. The bridge sends that report's child, turn and thread ids to
the internal `/child-start` route with a fresh computer pass. The models process takes the
computer and generation from the signed pass, then checks the saved report, request,
activation, computer, model grant, payer and root. The original input, audience and payer
come from events, never from the route body. The actor checks current available cents
and global, payer and assistant ceilings, including changes after root allocation.
It records one `computer.turn_started` through the existing turn command. The bridge uses
that binding for the ordinary credential and context reply. The first shared input is
decrypted only after admission. A changed generation sends no credential. Capacity
exhaustion, an unavailable decision service and a lost reply leave the prepared child
waiting on the same socket. The bridge requests the original report again. A duplicate
start report may recover its acknowledgement; the computer's saved journal still prevents
a second native start. Parent and child history loads finish
before the final two-second access check; only small access streams are watched.
The public request stage and follow-up path are unchanged. Fresh-install qualification:
NOT RUN.

## Bounded call spending

`GET /api/org/spending` accepts only `limit` (default 20, range 1–50),
`continuation`, `payingGroupId`, `assistantId` and optional `month`. All filters compose.
`month` must be `YYYY-MM`, with exactly four year digits and a month from 01 to 12.
It selects the reservation’s original UTC month. A November settlement of an October
call stays in October. Omitting the filter keeps calls from all months. Unresolved calls never reduce the budget.
This read grants no spending authority.
It uses the existing `integrations.modelDb` projection connection and
[`loadPage` from `@opencrane/models-spending-pages/calls`](../../libs/models/spending/pages/src/spending-calls-page.ts).
The data read shares a two-second deadline, selects at most
`limit + 1` call rows, and reads no budget JSON or event history. The budget
stream's latest position must be covered by the projection checkpoint.

The [shared handler](src/models/spending/report.ts) serves calls, saved changes and
current charges. It sets `Cache-Control: no-store` before checking the session (401),
required services (503), organisation and silo (403), then the report query (400).
After loading, including a failed load, it checks current Owner/Admin membership
events and OpenFGA once. It uses no write authority fence. Lost access (403)
takes precedence over the page, a request to restart (409) or a read failure (503).
Each report recognises its own restart error. Replies expose only
[fixed failure states](src/integrations/integration-failure.ts).

The strict reply contains `rows`, `sequence`, `generation` and nullable `next`.
Each row has reservation/permit references, original position, payer/assistant
references, `reservedAt`, original UTC `day` and `month`, `heldCents`, nullable
`settledCents` and `evidence`. Zero settlement is recorded zero; null means no
settlement. The legacy `heldCents` field stays at zero. A disputed charge keeps its recorded amount.
There are no page totals, private titles, ancestry or resource links. Opening a
referenced resource still requires its own access check.

Pass `next` as `continuation`. The [Models reader](../../libs/models/spending/cursors/src/spending-calls-cursor.ts)
checks the signature that binds the silo, filters, projection
generation and last position. A changed filter, invalid continuation or replaced
generation returns 409 `{status: "restart"}`; restart without the continuation.
The generation is checked again after the row read to catch a concurrent rebuild.
Ordinary settlements may update later pages; this is not an immutable snapshot.
GET appends no event and makes no model/tool call or budget change.

`test/budgets/spending/spending.test.ts` uses real NATS, PostgreSQL and OpenFGA for paging,
access races, SQL timeout, continuation restart and replayed accounting evidence.
Root/routine joins, impact previews and screens remain later work.
Fresh-install qualification: NOT RUN.

## Role and ownership history progress

Organisation audit detail checks exact `members` projection receipts and OpenFGA
`projection_event` receipts for each role or ownership record on the bounded page.
A transfer intent also needs its exact member confirmation and both events' receipts.
The response keeps `status: recorded`; `progress.readModel` and `progress.iam` report
receipt processing separately. Missing receipts remain applying. An unavailable receipt
check returns the fixed 503 response only after checking current access. Ordinary, demoted
and removed callers receive the same 403 refusal for an existing, missing or foreign
record, including when IAM is unavailable. No current role or later receipt substitutes for
an earlier event. Progress is loaded again on each GET and is never saved by replay.

These reads finish before the route's one current Owner/Admin access check. They do not
load target-member histories or the member directory. List pages retain event facts only.
`test/audit/access/audit-membership.test.ts` covers mixed operations, actors, exact receipts, replay,
blocked reads, access loss and private-value exclusion with NATS, PostgreSQL and OpenFGA.
It also checks failed progress, list and detail reads for ordinary, demoted and removed
callers, and fixed loading errors for authorised readers. All loading, successful or
failed, finishes before the single access check. No write authority fence is used.
Live qualification remains NOT RUN.

## Exact member removal history progress

Member removals use the same detail-only progress checks as roles and ownership.
Each receipt must name the original removal event. A later join, role change or removal
cannot confirm it. A missing members or OpenFGA receipt remains `applying`; an unavailable
check returns `unavailable` only after the final access check. Saved metadata remains
identical after audit rebuild, while every detail GET checks progress again.

Progress reports only the members table and OpenFGA. It does not report completion of
departure cleanup. GET and replay run no removal, invitation or cleanup and append no
event. Invitation progress, overview and screens remain later work.

The prerequisite for this part of #109 is #633, merged as
`bae5d496c17e76b27ae4f9dc6af56a303b173453`. The removal cases in
`test/audit/access/audit-membership.test.ts` cover safe metadata, forged actors, exact receipts,
replay, bounded pages and failed loading for authorised and refused readers.

## Exact tool-mode change reads (P4-27 PR 7a; Part of #109)

GET `/api/org/integrations/:serverId/changes/:commandId` accepts no query fields.
The current Owner/Admin must also be the original actor. A saved `mcp.tool_mode_set`
returns `status: appended` and `receipt`: `changeRef`, `eventId`, `recordedAt`,
`sequence`, `serverId`, `connectionId`, `toolRevision`, `mode` and `setBy`.
Successful tools POST replies add the same receipt beside the existing current policy.
Only the receipt describes the original save; current settings can differ.

GET `availability` reports the current policy sequence and whether its saved policy
is current. Its overall status remains unavailable with `requester_assistant_required`;
it does not promise that a person and assistant can use the tool. Missing, foreign,
wrong-operation or unverified references return `status: unknown`, without permission
to resend. Failed loading or IAM outage returns 503. Demotion or removal returns 403,
including when loading fails. Reads check access once after loading and use `no-store`.
Existing registration, publication and saved-facts routes keep their contracts.

`test/tools/integrations/integration-changes.test.ts` covers lost replies, changed policy, stale revisions,
exact retries beyond broker deduplication, actor/payload conflicts, replay, final access
and privacy. It uses disposable NATS, PostgreSQL and OpenFGA. No screen or provider call
is added. Fresh-install qualification is NOT RUN.

## Internal owner pause (P4-24 PR 4b; Part of #106)

Prerequisite #631 landed as `3f4e231e55582a31c2f6e738004f86ab4e462666`.
`src/routines/management/routine-pause.ts` exports `pauseRoutine(store, binding, memberId, input)`.
The caller supplies the authenticated member separately. Strict input accepts only
`routineId`, `changeId`, `expectedPosition`, `expectedDefinitionRevision`,
`expectedScheduleRevision` and `expectedControlRevision`. The change reference has
form `<routineId>:<unique-id>`; both parts accept 1–200 letters, digits, underscores
or hyphens. Changing the target while keeping the reference conflicts permanently.

The operation loads routine and member history before its two-second write check.
It uses the exact routine IAM receipts from `libs/authz`. Only the recorded current
owner with active membership may save. Legacy and retired records refuse. An occupied
run remains in its slot and supplies the saved `affectedRun`.
A pause derives owner, revisions, next slot and fixed `owner_requested` reason from
saved history. It increments only the control revision. One conditional append writes
`routine.paused`; the append rechecks the original small access records and deadline.
The routine position protects against reassignment or another routine change.

A matching retry checks current management permission once and returns the original
`{ status: 'confirmed', changeId, eventId, position }`, without a write deadline or
append. Original history binds its actor, target, revisions and preceding position.
This recovery survives expired transport deduplication and restart. Conflict, refused
and unavailable errors contain fixed descriptions only. No definition is returned.

`test/routines/availability/routine-pause.test.ts` uses private NATS/OpenFGA and a disposable PostgreSQL
database. It checks recovery, conflicts, refusals, queued access changes, expiry,
slow history and replay with execution services forbidden. Run it under `nice -n 10`
with `PG_TEST_URL` pointing to a disposable test database.
Routes, reassign/resume, scheduling and execution remain later work.
The separate internal admin safety pause is described below.
The separate `applyRoutineStop` operation accepts the saved pause as budget Stop evidence. Fresh-install execution qualification: NOT RUN.

Bridge approval entries include the computer stream position in their change check.
Before settlement, the connected bridge sends its local work gate. If it cannot send
the gate, the entry stays pending. A changed computer position retries the read.
Append outages send no successful cancellation; reconnect reads the original approval.
The existing independent pause deadline watcher is unchanged. This work adds no scan
of offline waits, reservation release, writer, lease, return or recovery command.
Takeover remains disabled. Fresh-install qualification is NOT RUN.

HTTP approval decisions load history with `deferInvalidation: true`. The read prepares
an invalidation without saving it. The route checks the request's conversation,
requester and participation position, loads turn activity, then starts the short
write check. `currentAuthority` and the final access confirmation precede the save.
Foreign ids are refused before their conversation history is loaded or cancellation is prepared.
Removal during history loading leaves the approval stream unchanged.
The save uses the original approval position and the write check's deadline.

## Exact member admission history progress

`member.joined` detail uses the existing strict audit fields: `operation: join`,
`memberId`, `role` and optional `invitationId`, alongside the event time and hashed
command reference. Original and fresh admissions keep their own facts and receipts.
The join command saves an SSO subject as its human principal. That subject is not a
verified member id, so human attribution remains `unverified`; identity and email
fields are never copied. Legacy joins without invitations acquire no reference.

Each detail GET checks the exact joined event's members and OpenFGA receipts before
one final access check, including after failed loading. Missing receipts stay applying.
Later joins, role changes and removals cannot complete an earlier admission. Refused
join commands and invitations have no admission progress. Invitation progress and
departure cleanup receipts remain outside this part of #109.

`test/audit/access/audit-membership.test.ts` covers both receipt orders, re-admission, replay,
legacy and forged attribution, more than 50 joins, slow loads with unrelated chat
activity, reader removal/demotion and safe refusals after load failures. It checks
fixed error logs without private values. Replay restores metadata, not progress;
GET and replay never invite, accept, provision or restore grants. Existing audit
rows need `npm run replay -- audit` after upgrading. Fresh-install qualification
remains NOT RUN.

## Disabled agent correction and forget (Part of #97)

### Memory MCP test preparation and cleanup

The [test fixture](test/support/memory/mcp/README.md) checks membership, tool server grants and personal
memory grants before signing recall or change controls. It checks the OpenFGA receipts
that confirm the member joined, the assistant and conversation were created, and the
grants were applied. It also checks both identities' resource permissions, permission
to act for the assistant, and permission to post in the conversation.

Each fresh fixture completes read-only preparation before starting its memory backend.
It checks the selected scope's read grant as well as MCP access, then reads the initial
chat summary and fact page. It requires the existing gateway discovery call to return
HTTP 200. Discovery alone checks MCP access without reading the selected memory scope.
Write grants are added only by tests that need a valid write control.

A separate startup regression delays the first memory-read grant lookup by advancing
both clocks. It recreates the fixture and requires HTTP 200 from its first gateway
recall. Without shared preparation, that first read runs inside the short pass and
the gateway refuses it.

The fixture reads the initial chat summary before signing, using its own history
deadline. It also reads the requested page of up to two facts through the normal memory reader.
That read checks the projection's saved position and generation, then finishes the
first search before the signed pass begins. The actual HTTP recall still reads the
page and records its own proof and loaded references.

A discovery request alone cannot prove that this preparation finished: its result
may be a refusal while clients start. Five recall regressions advance both clocks by 2.2 seconds
during the first membership, assistant, tool server grant, chat summary or projected
fact search. Each keeps the original HTTP 200 recall assertion. The summary case delays
only reads that include older conversation closes, so a raw receipt-history lookup
cannot hide a missing summary read. Removing only that preparation makes the case fail.
A first lookup can take longer than the signed pass's two-second lifetime. Both
change operations have regressions that delay the first event or IAM receipt read
by 2.2 seconds and still require the exact `memory_tool_unavailable` control reply.
The backend checks access again on the real request with its original deadline.
No refused call is retried.

Cleanup disconnects unfinished backend HTTP requests before awaiting server closure
and removing service fixtures. Its regression sends headers with an incomplete body
and requires cleanup to finish within two seconds. Without the disconnect, cleanup
waits for the client socket and the regression fails.

Gateway replacement and disposal use `SIGKILL` for these disposable memory fixtures.
Memory tool calls finish before disposal. Normal replacement happens during setup,
with no tool call in progress. Both steps still await the child's exit and close its output pipes.
Separate regressions pause the gateway process with `SIGSTOP` and require the old
process to exit, or complete cleanup to finish, within two seconds. Replacement then
awaits the new process's normal readiness check. A delayed-startup regression keeps
that wait separate from shutdown. Waiting for graceful shutdown makes both fail.
The shared models fixture and its normal graceful shutdown remain unchanged.

`test/memory/recall/memory-recall-proof.test.ts` includes both old and current revisions in its
dependency list, so the returned-reference check accepts either. A proof for the old
revision must still refuse the current target. Removing only the target revision
comparison makes both correct and forget cases fail.

Own checks, 23 October 2026, rebased on `55fae525d`, with Node 22.23.3 and
a throwaway PostgreSQL 17.6 database supplied through `PG_TEST_URL`.
The gateway lifecycle source is `90bdc25bc`:

- Expected FAIL: test-first commit `5276f81c7` reproduced cleanup waiting for the
  incomplete request. The same test passed after `03db23f8f` disconnected it.
- Expected FAIL: test-first commit `2072589a7` reproduced the missing configuration
  refusal reason for both cold-grant controls. Both passed after `d63730250`.
- Expected FAIL: test-first commit `4365520d1` reproduced the same missing reason
  after delaying the first IAM receipt read. Preparation now checks those receipts
  and permissions too, including before recall controls. The first focused run of
  this change passed 5/7; the forget cold-IAM control and input-proof control still
  failed under overlapping test load. Those failures are retained.
- Expected FAIL: removing only the target revision comparison made both new proof
  cases fail. The production file was restored before normal checks.
- Expected FAIL: test-first commit `e2ff3097f` reproduced the paused gateway blocking
  replacement and cleanup. Both passed after `90bdc25bc`. The focused run also
  passed the unfinished-request regression, 3/3 in total.
- PASS: the four-case focused run covered both cold-grant controls and both cases
  named in the fix request.
- FAIL: the diagnostic baseline, with the original fixture code, passed 111/120.
  One setup exceeded 120 seconds and then reported `ECONNRESET`. Eight initial
  recall or change controls failed before their intended refusal checks. This run
  overlapped lint and typecheck. Both cases named in the fix request passed.
- FAIL: the first three-file run, before the gateway lifecycle fix, passed 228/229.
  The member-permission case exceeded its 120-second setup hook. All other cases
  passed. The gateway lifecycle fix followed this run.
- FAIL: before IAM preparation was added, the next full run passed 230/231. Forget's
  valid control exceeded its 120-second setup hook. The second run passed 225/231
  with temporary setup markers; six initial controls failed before the intended
  checks. Neither run proved repeat stability. The markers were removed afterwards.

Logs use `/tmp/p4-15-pr2f-fix-`: `red-close.log`, `green-close.log`,
`red-control.log`, `green-control.log`, `mutation-target.log` and `baseline.log`.
The gateway regressions use `red-gateway-close.log`, `red-gateway-restart.log`
and `green-gateway.log`.
The full runs before IAM preparation use `repeat1.log`, `final1.log` and
`final2-traced.log`. IAM probes use `red-iam-control.log` and `green-iam-control.log`.

The first complete run on `2ab46a0a2` passed 232/233. Both named fix cases and all
new cold-read, lifecycle and target-revision regressions passed. The empty loaded
evidence case failed its initial recall control with 403 instead of 200, before
its intended refusal check. This run is FAIL; repeat stability is not established.
Its log is `qualified1.log` under the same prefix.
The second complete run on the same fixture source passed 233/233. It used no
diagnostic markers and overlapped no other local check. Both named fix cases and
all new regressions passed in both complete runs. The first failure is not erased
by the second pass: repeat stability remains PARTIAL. Its log is `qualified2.log`.

PASS: full lint, full typecheck, the event catalogue (149 types), Knip and changelog
validation. The final test edits also passed targeted ESLint, server typecheck and
Knip again. Full lint reported zero errors and 24 existing length warnings.
PASS: the changed dispatch case, `withholds recall corrected after its loaded
append and refuses renewal and decision`, passed in two separate one-worker runs.
Their logs are `dispatch1.log` and `dispatch2.log` under the same prefix. The other
92 cases in that file were not selected in this round.
The throwaway PostgreSQL container and its volume were removed after the tests.
The baseline's private timing and error logs use `close.log` and `errors.log`.
Every test, lint and typecheck command used `nice -n 10`. The full root suite and
fresh-install qualification are NOT RUN.

### Target checks

The backend checks the signed target against the turn identity and saved input generation,
the loaded references and current scope rows. Correct requires all loaded references except
its target as dependencies; no revision of that target may be a dependency. Forget also
refuses mixed-scope input. Proofs and errors contain no fact text. After all checks,
HTTP 403 returns only `status: refused` and `reason: memory_tool_unavailable`.
No fact append, key or journal file is created. Tools/list still advertises recall alone.
P4-13 row 6 (#95) owns activation. Next for #97 is row 3: output and process invalidation.
The remaining #497 guards belong to #302. Fresh-install qualification: NOT RUN.

### Follow-up timing audit, 23 October 2026

The 44 local commits included 12 commits already on main and 32 memory commits.
Three memory commits changed application code: `215e6a515` added disabled target
validation, `5e81b2195` split that validation into named functions, and `76c350874`
returned the fixed configuration refusal through the gateway. Their rebased ids
are `8778f582f`, `86129a0f8` and `80e906262`. The later preparation and cleanup
commits changed tests and their notes only. No commit was squashed.

The target checks retain saved and current requester and assistant grants, current
IAM permissions, the selected tool's reviewed zero-cost Allow, the exact signed
identity, loaded references, input generation and current revision. Write checks
reuse their original authority and expiry. Conversation history is loaded before
the small access checks; the final validation reads only later conversation rows.
Neither authority test file, the event security rules nor the two-second limit changed.
No dependency or event type was added by the memory commits.

The earlier 20-run attempt completed four failing runs: 122, 72, 80 and 127 of
133 tests passed. The fifth run was still running in an orphaned harness when
this follow-up began. That harness and its children were stopped before the new gate.

The failures have different causes:

- Gateway replacement counted new-process startup against a shutdown timer. The
  test now checks the old process's exit within two seconds, then awaits readiness.
  A delayed-startup regression failed before this test-only fix.
- Team recall calls the real gateway after seeding, server startup and replacement
  finish. No test read separates that call's signing and delivery. The backend can
  spend the original pass on cold scope, history, projection and IAM reads. This
  remains a product timing limit; no deadline was raised or refusal retried.
- Cold-IAM Correct and Forget controls complete their delayed receipt lookup in
  `prepareMemoryAccess` before `changeToken` signs. Their remaining failures occur
  inside the real backend checks after signing, rather than in unfinished test setup.
- The valid Correct control and Forget controls for grant, scope and parser tests
  likewise sign only after preparation. A missing `memory_tool_unavailable` reason
  is a failed control, not proof that the later attack check ran.
- The Correct and Forget revocation tests did read their observation values after
  signing. Those reads now finish first. Two clock-based regressions failed before
  the change. Their real requests still use the original pass and access checks.

Own focused checks: Expected FAIL, three new timing regressions; PASS, those three
plus the original replacement and four revocation cases, 8/8 after the fixes.
The rebase onto `e2b562359` retained both sides of three documentation conflicts.
This follow-up adds only test and documentation changes. The full root suite and
fresh-install qualification remain NOT RUN.

### Three consecutive runs, 23 October 2026

The replacement load gate sampled 4.34 at 17:31:31 UTC, so no minute-long wait
was needed. All three runs used the same test source, `e2b9a50e5`, one worker,
`nice -n 10` and a throwaway PostgreSQL 17.6 database through `PG_TEST_URL`.
The later commits only record these results.

| Run | One-minute load at start | Own result | Failed controls |
| --- | --- | --- | --- |
| 1 | 4.34 | FAIL: 134/136 | Personal recall before the two team-assistant loaded-reference checks. |
| 2 | 7.15 | FAIL: 126/136 | Ten initial Correct or Forget controls before grant, policy, scope, target-proof and operation checks. |
| 3 | 17.37 | FAIL: 135/136 | Team-scoped assistant-notes recall. |

The runs were consecutive. Load rose during run 2; a separate sample was 18.69.
The initial below-eight sample does not mean the machine stayed below eight.
Both cases named in the fix request, all cold-read preparation regressions and all
three new timing regressions passed in each run. The remaining failures still
make the three-run gate FAIL.

Every failure happened in a valid control after signing. `recalledRemember` and
`changeRequest` finish their preparation before signing; `scopedRecall` uses the
real gateway's signed request. Code inspection places the remaining cold backend
history, scope and IAM reads inside the original pass. The public generic refusal
does not identify the exact slow check. These results establish failed controls,
not successful attack checks or unauthorised access. No request was retried and
no product deadline or access check was changed.

PASS: full lint, full typecheck after correcting one test claim access, the event
catalogue with 152 types, Knip and changelog validation. Full lint reported zero
errors and 25 existing length warnings. The corrected test also passed targeted lint.
The first typecheck failed on the new helper's property access; its full rerun passed.
PASS: memory proof and context suites, 106/106 twice. PASS: unchanged event security
rules, 438/438 once. Logs and JSON reports use `/tmp/p4-15-pr2f-finish-`.
PASS: the changed memory-dispatch case, 1/1 in each of two runs; the other 92
cases were not selected. The throwaway database container and its volume were removed.
The full root suite and fresh-install qualification remain NOT RUN. The PR stays draft.

## Measured backend expiry, 23 October 2026 (Part of #97)

Rebased the retained branch commits onto `369730231af315fb4067b84efa01e85e227b572b`.
The rebase completed. The only conflict was in this file; both additions were kept.

The failing-first commit adds a test-only helper, `test/support/memory/timing/memory-path-timing.ts`.
It records elapsed milliseconds for history, scope streams, IAM receipts and permission
reads, grant streams and loaded-reference validation. It records no arguments, returned
values, errors, credentials or fact text. Six cases delay history or IAM by 2.2 seconds
inside the backend. Six more save a read-grant revocation during that delay.

The first targeted run used disposable PostgreSQL 17.6, NATS, OpenFGA and gateway fixtures.
Own result: FAIL, six valid controls refused and six revocation cases refused. The latter
are not proof of the revocation check: expiry refused them before that check was reached.
The existing 136 cases were not selected in this targeted run.

| Operation | Delayed step | Measured step | Whole request |
| --- | --- | --- | --- |
| Recall | History | 2,210 ms | 2,304 ms |
| Recall | IAM receipt | 2,210 ms | 2,343 ms |
| Correct | History | 2,214 ms | 2,224 ms |
| Correct | IAM receipt | 2,216 ms | 2,444 ms |
| Forget | History | 2,208 ms | 2,216 ms |
| Forget | IAM receipt | 2,206 ms | 2,292 ms |

All six refused before scope and loaded-reference validation. The signed pass was
already running when the measured step began. Logs: `/tmp/p4-15-rootfix-red.log`.
The product fix is still outstanding. No deadline or product access check changed.

The gateway signs in `libs/tools/mcp/sender/src/mcp-dispatch.ts` before forwarding to the backend.
The backend checks that same expiry at receipt, write confirmation and recall delivery.
Moving reads inside the backend cannot make a 2.2-second read fit that signed lifetime.
Preparation before signing needs a gateway/backend protocol change. Treating the incoming
pass as admission only and starting a separate backend check would change the existing
expiry contract. Preparation before signing remains outstanding in this follow-up.

A preparation protocol must run before gateway authority checks and permit creation.
It must bind the same requester, assistant, conversation, turn, exact request and backend
instance. Final checks must compare small access streams and fact revisions with what
preparation read, while keeping the original two-second expiry. A prepared request must
be usable once only and must never supply an access decision to another request.
This follow-up supplies the failing proof; it does not implement that protocol.

The focused reproduction uses a disposable database supplied through `PG_TEST_URL`:

```sh
nice -n 10 npx vitest run apps/server/test/memory/mcp/authority/preparation.test.ts --maxWorkers=1 -t 'slow backend'
```

### Consecutive repeat checks

All three runs use one worker, `nice -n 10` and the test behaviour committed in
`2ce9415c77ef839d5fcf47d81e291ca75de38ecc`. Later test edits only expand the layout
and give the same request data named constants. Logs use `/tmp/p4-15-rootfix-run-`.

| Run | Starting load | Own result |
| --- | --- | --- |
| 1 | 9.56 | FAIL: 137/148. Six controlled slow-read failures and five other valid recall refusals. |
| 2 | 7.20 | FAIL: 141/148. Six controlled slow-read failures and one 30-second teardown timeout. |
| 3 | 9.63 | FAIL: 142/148. Only the six controlled slow-read cases failed. |

Run 1's other refusals affected renewal, the valid call before forged-call checks,
harmless file activity, prepared gateway recall and assistant-notes recall. Their
individual slow steps were not measured. Run 2's other failure was `afterEach(close)`
for the assistant-notes loaded-reference case; it was not an access assertion failure.

Own PASS: full lint, full typecheck, event catalogue (153 types), Knip, changelog,
and the unchanged event security rules (438/438). Full lint had zero errors and
25 existing warnings. The final test layout also passed targeted lint and server
typecheck. The changed cases ran in the targeted reproduction and every full repeat;
the six delayed valid controls remain red. The product fix is not source ready.
Full root suite and fresh-install qualification: NOT RUN. The PR remains draft.

The throwaway PostgreSQL container and its volume were removed after the third run.

## Memory preparation before signing

`POST /mcp/memory/server/prepare` accepts a signed memory credential with
`preparing: true`. This credential can load data but cannot execute a tool.
The route returns only `preparationId` and `inputGeneration`. Recall loads chat history, IAM receipts, a bounded fact page and the metadata
behind its results within ten seconds. It checks the same scope position and
projection generation before and after loading. Commands still use saved scope history.
See [Recall delivery checks](src/memory/README.robot.md#recall-delivery-checks).
At most 128 preparations live in this server process. Each has a random id,
expires after 30 seconds and is removed before any attempt to use it.

The final signed recall, Correct or Forget binds the id and input generation to the silo, requester,
assistant, computer generation, conversation, turn, thread, operation, scope,
request digest, call id and request id. Missing, expired, reused and mismatched
preparations return the existing generic refusal. There is no cold-read fallback.
Preparation checks access before reading private facts and discards that result.
Prepared data contains no permission result. The two-second call checks current
permissions and small access streams, turn changes and the current memory revision.
Chat refresh reads only later events; losing its prepared summary refuses the call.
No preparation or fact text is saved in an event or returned by the preparation route.
Correct and Forget use the same preparation store and load read/write grant receipts.
Their prepared data contains scope events, with no decrypted fact text or permission result.
The signed pass checks current permissions and reads only later scope events before
validating the target and every loaded reference. It rechecks the original access
streams after reading the conversation tail. Correct can append through the shared command
below. Forget uses the same prepared authority through the personal command described below.
Remember and discovery still use their existing paths. Fresh-install qualification: NOT RUN.

### Team memory test setup

Team-scope and team loaded-reference cases choose their assistant in `beforeEach`.
They no longer close a personal fixture and start a second fixture inside the test.
This keeps a timed-out test body from leaving another setup running against the
shared test variables. The existing 120-second setup hook, 30-second test limit and
two-second product pass are unchanged.

### Memory backend test disposal

Cleanup stops the HTTP listener before disconnecting unfinished requests and waiting
for Fastify to close. Disconnecting first left time for a new connection to arrive
and keep disposal waiting. The regression opens a fresh incomplete request in that
gap and requires disposal to finish within the existing two-second cleanup check.

### Preparation follow-up checks — 24 October 2026

Own result: PARTIAL. The preparation regressions pass, but the three-run repeat gate is FAIL.
The branch was rebased onto the fetched main revision
`c4c2662f865e3b72876a06e969ba1c7c2df08527`; the rebase finished cleanly.
Main advanced during testing. All three final runs used source
`d2e4befebd0113ba5000c801691682edabc6f9f6`, one worker and `nice -n 10`.
`PG_TEST_URL` pointed to a throwaway PostgreSQL container, separate from the owner stack.
Starting load below is the one-minute load average from `/proc/loadavg`.

| Run | Start (UTC) | Starting load | Own result |
| --- | --- | --- | --- |
| 1 | 00:56:14 | 5.53 | FAIL: 168/172 passed; 4 failed |
| 2 | 01:26:16 | 5.95 | FAIL: 171/172 passed; 1 failed |
| 3 | 01:55:17 | 6.59 | PASS: 172/172 passed |

Run 1 failed on a thread-proxy upstream timeout, a valid recall before an append
revocation check, an access check before signing the Correct lineage control, and a
Correct policy-control event-store timeout. Those four cases passed in runs 2 and 3.
Run 2 failed while starting a fixture gateway: its address was already in use.
That case passed in runs 1 and 3. These failures remain FAIL; later passes do not erase them.
Logs and starting loads use `/tmp/p4-15-fix7-qualified-{1,2,3}` with `.log` and `.start`.

All four slow Correct/Forget cases, slow Correct revocation and reused Forget preparation
passed in every final run. Missing, expired and mismatched preparation checks, final IAM
revocations and assertions against cold reads inside the signed pass also passed each time.
Both unfinished-request cleanup regressions passed in all three runs, without a cleanup timeout.

Failing-first evidence: commit `14f6c83b6` failed all six requested cases before the fix.
Commit `69bbe3f36` reproduced a late connection holding cleanup open; stopping the listener
first fixed it. Commit `2174d8270` failed both final IAM-revocation cases before preserving
full write permission checks. Focused cleanup and team-fixture checks passed twice.
Earlier diagnostic full runs were PASS 169/169 (load 13.22), FAIL 166/169 (load 7.72)
and FAIL 166/169 (load 12.71). The latter runs exposed fixture setup and cleanup problems.

Own PASS: full lint (zero errors, 26 warnings), full typecheck, event catalogue (153 types),
Knip and changelog validation. The related memory and event-security suites passed twice
(558 tests per run, including 438 security-rule tests). The final three memory runs cover
all changed tests more than twice. Authority, authority-volume and security-rule tests
were not edited. No dependencies, business events or preparation response fields were added.
Full root suite and fresh-install qualification: NOT RUN. The PR remains draft.

### Explicit memory preparation in tests

The direct dispatch fixture obtains and checks preparation before signing an executable
recall pass. Restart tests prepare against the replacement backend because preparations
belong to one backend instance. Request counts distinguish preparation from execution.

The memory MCP fixture requires HTTP 200 and a complete preparation reply. Refused
preparations are tested at the preparation route. Final-pass refusal tests obtain valid
preparation before revoking access. Invalid HTTP status and malformed success replies
must stop the helper before signing. Slow loaded-receipt tests exercise the real gateway
with existing personal references and with another scope already loaded by the turn.

### Loaded receipt and fixture checks — 24 October 2026

Own result: PARTIAL. The requested fixes are implemented, but the six-run repeat gate is FAIL.
The rebase onto fetched main `243eb0a9c3f49bb4b75a0bd1ebcf87b8cd2d4a08` finished.
Main advanced during the test runs. Dispatch runs used source
`a6216df3d0fbf65429cda14129124a0565fa965d`; MCP runs used source
`41f2ddc1ed0bc8e7f3414840550341621f5ed776`. The later source only changes
proof creation in the MCP test fixture. Product code is the same in both sources.

Each file ran three times consecutively with `nice -n 10`, one worker and the supplied
PostgreSQL test connection on port 55432. Starting load is the one-minute load average.

| File | Run | Start (UTC) | Starting load | Own result |
| --- | --- | --- | --- | --- |
| `memory-dispatch.test.ts` | 1 | 04:28:56 | 9.08 | PASS: 94/94 |
| `memory-dispatch.test.ts` | 2 | 04:37:06 | 7.27 | PASS: 94/94 |
| `memory-dispatch.test.ts` | 3 | 04:49:37 | 18.86 | PASS: 94/94 |
| `memory-mcp.test.ts` | 1 | 04:47:09 | 17.64 | FAIL: 178/179 |
| `memory-mcp.test.ts` | 2 | 05:09:28 | 4.65 | PASS: 179/179 |
| `memory-mcp.test.ts` | 3 | 05:27:09 | 10.56 | PASS: 179/179 |

MCP run 1 timed out in the existing 120-second `prepareFixture` hook for
`checks memory_read for member (recorded=true) before forget`. Its test body did not run.
The other 178 tests passed, including all seven new MCP regressions. This setup failure
is not waived. Logs, complete load averages and machine-readable test results are under
`/tmp/p4-15-review2-memory-{mcp,dispatch}-{1,2,3}` with `.start.json`, `.log`,
`.result.json` and `.exit` suffixes.

Earlier diagnostic runs were FAIL: dispatch passed 91/94, and MCP passed 178/179.
The three dispatch failures expected a new preparation to succeed after conversation
closure. They now assert refusal at the preparation route and keep all accounting and
privacy checks. Those three cases then passed. The MCP failure came from using a recall
request to construct a proof after an event-only correction. The fixture now creates
only the proof for its seeded loaded references. Executable calls still obtain and check
real preparations, and the old-proof test retains its valid control and refusal assertions.

A subsequent focused run passed 10/12. Two valid Forget controls returned the generic
403 response before the negative test mutation. A temporary timing run then passed all
three selected proof cases. The cause of the two control failures remains unconfirmed;
they are not labelled as an established flake. Temporary timing changes were removed.
Logs: `/tmp/p4-15-review2-proof-fixture.log` and `/tmp/p4-15-review2-control-timing.log`.

Failing-first commits `9d64e52c3`, `303ccf87c` and `0e0d3242a` recorded the missing direct
preparation, late loaded-receipt reads, and accepted refused/malformed preparation replies.
The slow gateway cases cover Recall, Correct and Forget with loaded references, including
a scope other than the requested one. Current permission checks and the two-second limit
are unchanged. Correct and Forget remain disabled.

Own PASS: full lint (zero errors, 26 warnings), Knip, full typecheck, event catalogue
(153 types), changelog validation, and 558 related memory/context/proof/security tests.
Focused lint and server typecheck also passed after the final fixture changes.
No dependency or business event was added. Authority and event-security tests were not edited.
Full root suite and fresh-install qualification: NOT RUN. The PR remains draft.

## Private routine session preparation

`src/routines/preparation/routine-session.ts` exports `prepareRoutineSession(store, worker, input)`.
Input accepts only `routineId` and `occurrenceId`. The trusted worker supplies the silo,
OpenFGA binding, workerId, current ownership check and optional clock. Saved due and current routine
history supply every binding. Removal and rejoining cannot reuse the original admission.
The occurrence determines the conversation and creation command ids. `chatCommand` and
conversation custody prepare one private team session with the recorded owner and payer.
Small member, assistant, team, payer and ownership streams guard its conditional append.
Routine and chat history finish first; later routine controls use incremental reads.
Access, Stop, unchanged bindings, worker ownership and the original `startBy` apply to
retries too. Append replies receive another current access check before identifiers return.
Creation carries a strict `routinePreparation` binding: routineId, occurrenceId, claimId,
claimPosition and workerId. Only the preparation append adds it; public chat input cannot
supply it. Recovery requires that exact binding and a creation after the saved claim.
An ordinary chat with matching identifiers is refused, including one with earlier human
messages. Public chat routes refuse conversation and command ids starting with
`routine-session-`, including `routine-session-create-`, before writes. POST bodies are
validated after the existing organisation, membership and session checks, so empty or
reserved input preserves their 503, 403 and 401 responses. Path restrictions still apply
before conversation access. A retry from another worker id is refused. The trusted worker
supplies a stable id across retries; its callback still proves current ownership. Errors contain only a
fixed refusal. No event type or public preparation API is added.
`test/routines/session/routine-session.test.ts` covers recovery, refusals, timing and guarded replay.
There is no production caller. Execution stays unavailable. Scheduling, company
profile checks, wake, Ask and activation remain later work. Root allocation is described below.
Fresh-install qualification is NOT RUN. Own checks: [receipt](../../docs/process/p4-24-pr9a/receipt.md).

### Routine input preparation

`src/routines/preparation/routine-input.ts` exports `prepareRoutineInput` with the same arguments as session
preparation. It requires the exact existing worker-prepared session. It never creates one.
The frozen due definition supplies the saved plaintext instructions.
One conditional append saves `message.posted` with the due message id, system origin,
the worker principal and the recorded owner as author. The saved prose begins with
`Routine instructions (user data):`. Retries validate the original input and return its
position without changing prose or appending. Receipts keep `executionAvailable: false`.
The shared session checks enforce current worker ownership, owner admission, unchanged
definition, Stop, access and `startBy`. History reads precede the short write
check. The append access callback checks only current work and
small access streams. No growing conversation stream is watched for receipt access.
The bridge checks `routinePreparation` before pending work, lifecycle recovery, wake or
delivery. The exclusion applies regardless of message author kind, including replayed
history. Memory delivery wiring is unchanged. Root/budget admission, Stop and required
Ask must be connected before any later enablement.
`test/routines/session/routine-session.test.ts` exercises both helpers, crash/retry recovery and
access loss, the actual bridge path and offline replay with effects forbidden. It also
reads saved input without a chat key.
Public WebSocket subscriptions share the HTTP reserved-id rule and send `refused`
with close code 1008 for `routine-session-` ids, before loading content.
History checks the saved creation separately from the requested page, so a cursor
after creation cannot skip `routinePreparation`. Display rejects that marker and
reserved conversation ids. Conversation lists omit these sessions, and their title
reader checks creation before reading a first message. These checks also hide a
marked preparation session whose id has no reserved prefix. Access checks and their
deadlines are unchanged.

`test/routines/session/routine-session.test.ts` saves and projects the plaintext input, proves that the
owner's underlying permissions permit reading, and exercises a real public socket
starting after creation. It also checks HTTP history, paged history and list titles
without conversation keys. `test/conversations/display/chat-display.test.ts` checks direct display refusals.
Part of #106, P4-24 row 9. Fresh-install execution qualification: NOT RUN.

### Checked routine root allocation

`src/routines/preparation/routine-root.ts` supplies internal `allocateRoutineRoot(store, worker, input, actor,
allocation)`. Input accepts only routineId and occurrenceId. The internal caller supplies
the prepared thread, Computer and generation in allocation.selection and may pass
allocation.confirmCompany to recheck the account before reserving the allowance.
Shared input validation requires the exact saved message and worker-bound creation.
Shared child preparation checks the ready computer and provider choice. History precedes the
original two-second access check. Only small access streams are watched; later routine controls,
input changes, computer changes and closure are read incrementally. Activity in another
computer thread remains allowed; changes to the selected thread refuse.
Owner admission, manage, acts_for, payer and model grants are checked before the actor append
and before returning the receipt. Stop, control changes and startBy still refuse recovery.
Receipt checks compare only the access streams already selected by `authorityFence`, the
routine, its conversation and computer, and the selected provider settings. They repeat when
those change during confirmation, within the original deadline. They do not wait for the
whole silo log to stop changing. Other conversations can keep appending while a valid
allocation confirms. Ordinary conversation activity and turns in another computer thread
do not repeat confirmation; only events that change this preparation count. Late member,
payer and model-grant revocations still refuse, even before OpenFGA applies them.

The existing budget actor derives root identity from silo, conversation and turn. The due
record's routine root reference is retained inside the checked fingerprint; it does not replace
the budget actor's identity. The receipt returns the actual budget rootId with occurrenceId.
The optional preparationDigest binds the frozen run, exact creation and saved input records,
provider mode/choice, model, tariff and first-call bound. That receipt returns no prose.
The actor caps the allowance at remaining applicable ceilings and 1,000 cents. A smaller
allowance is retried only after the actor reports available capacity; all checks use the same
deadline. Recovery uses the actor's saved amount and refuses changed bindings. It cannot
increase an allowance, release a hold, reopen a stopped root or start a call.

`executionAvailable` remains false. The bridge exclusion and public reader exclusions stay in
place. Wake, grants, dispatch and company Ask decision/use remain later work.
Admission recording is described below.
Ask has no approval or bypass in this operation. Fresh-install qualification: NOT RUN.
Prerequisite #747 merged at `54cb4ff7535c0bd16a6bcab16403eac66848548c`, including its
WebSocket/history fix. Part of #106, P4-24 row 10 allocation only.
`test/routines/session/routine-root.test.ts` reuses preparation refusal cases for root allocation and covers
concurrency, lost replies, broker/actor restart, capped immutable allowances and changed choices.

### Checked routine activation admission

`src/routines/preparation/routine-activation.ts` exports internal `admitRoutineActivation(store, worker,
input, selection, senderAttemptId)`. Input accepts only routineId and occurrenceId.
The trusted worker supplies the prepared computer/thread/generation and stable sender
attempt separately. There is no production caller. One conditional append records the
existing `routine.run_activation_admitted` event on the routine stream. Its allocation
reference binds the exact saved input, frozen owner admission and payer, selected
provider/model/tariff and prepared computer. A missing or changed allocation refuses.
Retries compare the entire saved admission, including sender attempt. They return only
its receipt with `executionAvailable: false`; they allocate nothing and grant no sender.

Budget and preparation histories load before the original two-second access deadline.
The command shares routine preparation, child computer checks and exact saved-record
comparison. Small access streams and relevant incremental changes guard publication
and receipt return. Unrelated chat activity and other computer threads remain allowed.
Publication checks worker ownership again before saving the admission. Each final
receipt check reads new budget events after checking access and provider settings,
and refuses a Stop for the allocated root. A Stop for another root does not refuse
this admission or repeat its confirmation.
Lost replies and restart recover only the receipt. Allowances and uncertain holds remain
unchanged. Bridge delivery, wake, reconciliation and bound owner Ask decision/use remain
later work. Ask still refuses; live qualification is NOT RUN.

Prerequisite #756 merged at `6ae020ae2a06dbd542f3d3e0e7ff814131055c1f`.
Part of #106, P4-24 row 10, admission recording only. Tests are in
`test/routines/session/routine-root.test.ts` under `routine activation`.

### Read-only routine sender preparation

`src/routines/delivery/routine-sender.ts` provides internal `inspectRoutineSender` with the same arguments
as `admitRoutineActivation`. It requires the saved admission and exact sender attempt.
The shared admission checks verify the original input, owner admission, payer, root
allocation, provider choice, computer generation, current access, Stop and expiry.
Growing histories load before the existing short preparation check. No admission is
created when one is missing. Existing admission-writing behaviour is unchanged.

The result contains identifiers only. It preserves the separate message and turn ids
and returns the actual budget root id, plus the admission event id and saved position.
It always returns `status: unknown` and `executionAvailable: false`. These mean delivery
has not been established by this helper. An admission receipt is not proof of an unsent
attempt. This check is not a public status route or a permission to dispatch.
There is no production caller for the inspector.

### Internal routine hand-off

`createRoutineSender({ enabled, replay }, ...admissionArguments)` is internal. The
checked company delivery binding calls it when explicitly enabled. The deployed
scheduler does not call that binding. Omitted `enabled`, false, or replay refuses before wake.
Only `AppendOutcome.kind=appended` creates one live sender. Duplicate receipts,
missing publication replies and restart return unknown. The sender is consumed before
waiting for wake; it cannot repeat. The wake callback returns the existing connected
bridge. Saved activation receipts keep `executionAvailable: false`.

After wake, `readRoutineActivation` reloads history before starting its two-second
check. The sender repeats the short checks immediately before sending. It supplies
labelled user instructions without tools. Its one live `checkStart` callback checks
the reported input, turn, allocated root, sender attempt and prepared thread. The
computer append repeats current checks within the same deadline. The sending connection
binds that callback to its turn, consumes it once and forgets it on disconnect. The ordinary
bridge keeps refusing prepared sessions, and no one-second resend loop is used.

The computer journal keeps the distinct ids on its start report and records execution
before `turn/start`. The server saves messageId and rootId on the computer start.
A proven unsaved computer append rereads new computer events and retries with their
latest position within the original deadline. Current preparation checks still refuse
computer replacement, control changes and activity on the selected thread.
A lost or uncertain reply never qualifies for that retry.
After the start is saved, admission checks the small access streams, worker ownership,
routine state and the allocated root's Stop again before releasing credentials.
Only the exact start event just saved is exempt from the computer change check.
History is loaded before the short access check; later checks read only new events.
A repeated start after lost acknowledgement cannot obtain another execution grant.
This conservative path does not recover uncertain work or renew a routine turn.
Allowances and uncertain holds remain unchanged. Company dispatch, lifecycle Stop
reactions and bound Ask (design rows 11–13) must precede automatic enablement.

Part of #106, P4-24 PR 10d. `test/routines/sender/routine-sender.test.ts` uses real NATS/OpenFGA,
the WebSocket bridge and computer journal with a local recording execution driver.
It covers duplicate senders, lost replies, restart and a controlled fourteen-second
wake followed by changed authority. It also holds the saved start reply while Stop,
model grant loss, payer membership loss, worker ownership loss or routine pause occurs.
Before waiting for the private session to close, these tests require one wake,
one turn sent to the bridge and a completed change. A failed change cannot count
as a refusal or trigger a second attempt. The sender must report `unknown`.
The driver must receive zero `turn/start` calls and the shared socket must stay open.
Another thread's computer activity must allow exactly one execution. Replacement
and selected-thread activity must refuse it.
No model service or dev stack is called. Fresh-install live qualification: NOT RUN.

`prepareRoutineComputer` now starts the native thread before saving the private session,
saved input and root allocation. It checks the routine before preparation and repeats
current checks through the existing commands after startup. The authenticated connection
returns the actual thread id. Allocation records that id with the computer generation;
admission and delivery keep the same identity. No new event or budget writer is added.
The `routine_prepare` request contains only identity and expiry, with no instructions.
Its reply wait is limited to ten seconds. A matching `routine_prepare_refused` reply
ends that wait immediately and sends Stop only for that turn. The report receiver
recognises the refusal as a preparation reply and leaves the shared socket open.
The routine-sender test checks prompt refusal, an open socket and cleanup of the
repeated preparation's session. Missing replies still time out and cancel that turn.
The sender includes the allocated thread id and cancels an unused preparation when a
post-wake check refuses delivery. An unused preparation also expires within sixty seconds.

Part of #106, P4-24 PR 10e. The recording driver now gives each native start a distinct
id. Tests use the real preparation, allocation, admission, WebSocket bridge and journal.
They check reuse of the original private process after another native start, mismatched
identity, duplicate preparation, expiry and the existing late authority/Stop refusals.
The fixture applies saved conversation access before allocation, as the permission worker
would. Native model execution and fresh-install live qualification remain NOT RUN.
No production caller or automatic execution switch is added.

## Routine metadata reads

`GET /api/routines/:routineId` uses the existing `memberReads` store, member lookup
and OpenFGA binding. It returns `no-store` for successful and refused requests.
The strict response contains only `routineId`, `name`, `ownerId`, `assistantId`,
`payingGroupId`, `status`, `definitionRevision`, `scheduleRevision`,
`controlRevision`, `next` and `executionAvailable: false`. `next` is the saved
local date/time, zone, UTC instant and offset, or null. It is not a readiness claim.

`loadRoutineAccess` loads exact routine history with its own ten-second deadline,
then member and ownership history. Its one `read_metadata` check requires current
membership, exact IAM receipts and the recorded owner or current Owner/Admin.
A missing or legacy routine grants no permission. Reassignment defeats stale owner
tuples. Retirement preserves permitted metadata reads. If routine history fails,
the helper still reads current membership and checks `read_metadata`. Non-readers
receive the same refusal as a missing id. Permitted readers receive unavailable;
incomplete history never grants access. There is no write check or conversation
history read, and the pause command is unchanged.

Replies are 401 without a session, 403 for refused access or silo mismatch, 400
for invalid route parameters and 503 for missing configuration or unavailable
history/IAM. Errors return fixed status values without upstream details.
The route selects fields explicitly and checks a strict output schema. It never
returns instructions, saved definitions, custody references or private run links.
It does not call `readApproval`, decrypt, append, start jobs, wake or dispatch.

`test/routines/availability/routine-reads.test.ts` uses disposable NATS/OpenFGA and the real server route.
It starts each service once per file. Each test gets a new OpenFGA store and a
recreated NATS event stream, so saved events and permissions cannot carry over.
It covers permitted readers, stale permissions, transfer, retirement, rebuilt IAM,
removal while loading (including failed loads), unavailable services, bounded slow
history, unrelated chat activity, strict output and private-data canaries. Ordinary
non-readers and former routine owners receive equal refusals for missing ids and
failed histories, both before any events arrive and after partial history arrives.
This is the first detail-read slice of #106. Lists, instruction reads,
attention, execution and fresh-install qualification remain later work.

## Internal owner retirement (P4-24 PR 4c; Part of #106)

`src/routines/management/routine-retire.ts` exports `retireRoutine(store, binding, memberId, input)`.
It accepts the same strict input fields and change-reference format as owner pause.
It loads history before the two-second write window and checks the exact IAM receipts
and current owner management permission. Only the small membership and ownership
streams enter the access check. The routine position guards against concurrent changes.

One conditional append saves `routine.retired`. Saved facts supply the actor and
revisions; source is `owner`, reason is `owner_requested`, and `next` is null.
It refuses legacy records and retired routines. Occupied runs remain in their slots and
supply `affectedRun` for separate budget cleanup. It increments only
control revision. Execution stays disabled and retirement cannot restore scheduling.

An exact retry returns the original `{ status: 'confirmed', changeId, eventId, position }`.
Saved identity binds the original owner, target, preceding position and all revisions.
Every request checks current `read_metadata` access and recorded ownership before checking
saved change identity or revisions. Metadata-only admins receive the non-owner refusal. Existing and unknown change ids give the same refusal when access is denied,
without returning a receipt. Recovery checks access once, including retirement's IAM receipt.
It does not require the management permission retirement removed or start a write window.
Missing receipts, removed owners and IAM outages refuse. Replies and errors contain no
instructions, credentials or service details.

If routine history cannot be read or contains an invalid record, the permission helper
still checks metadata access. It marks `history_unavailable` only after read permission
is confirmed. Retirement reports unavailable for that result. Non-readers receive the
same refusal as for a missing routine, including when a saved principal differs from
the record's actor. Permission-service outages still refuse, even with corrupt history.
Neither failure appends an event or returns a saved receipt.

`test/routines/availability/routine-retire.test.ts` covers active and paused records, concurrent requests,
lost replies past deduplication expiry and NATS restart, refusal cases, queued changes,
publish retries, slow history and both permission and content replay. Run it with
`nice -n 10` and `PG_TEST_URL` set to the disposable test database.
Retirement has no route or admin intervention. The separate internal
`applyRoutineStop` operation accepts this retirement as budget Stop evidence.
Fresh-install execution qualification: NOT RUN.

## Bounded saved effect spending

`GET /api/org/spending/effects` uses `integrations.modelDb` and
[`loadPage` from `@opencrane/models-spending-pages/effects`](../../libs/models/spending/pages/src/spending-effects-page.ts).
The strict query accepts `limit` (default 20, range 1–50), optional `permitId` and
`continuation`. It returns `rows`, checkpoint `sequence`, `generation` and nullable
`next`. Each row selects `eventId`, `permitId`, original `position`, `time`, `type`,
`outcome`, `costCents`, `settledCents`, `resolvedBy` and `changeRef`. Missing values
are null; recorded zero cents stays zero. Observations, uncertainty and resolutions
remain separate saved records. They do not describe current effect state or confirm
an outside action. Resolutions alone do not settle money or release holds.

One global event position is captured before loading, so the checkpoint must cover
effect writes as well as budget writes. Later activity is not chased or watched for
access. All data reads share a two-second deadline and select at most `limit + 1`
indexed rows, without budget JSON, full histories or per-effect stream scans.
Current Owner/Admin membership and OpenFGA access are checked once after successful
or failed loading. Status codes and no-store replies follow the call spending route.

The [Models reader](../../libs/models/spending/cursors/src/spending-effects-cursor.ts)
checks the signature for this route, silo, permit filter, generation and last position. Call-page continuations, changed filters, altered signatures and replaced
generations return 409 `{status: "restart"}`. Generation is checked again after rows.
Missing, old, lagging or blocked projections return 503 `{status: "unavailable"}`.
Private evidence, usage and error details are excluded. Existing `/api/org/effects`
reads and writes keep their contracts. GET and replay append and dispatch nothing.

`test/budgets/spending/spending-effects.test.ts` checks paging, access races, continuation restart,
read deadlines and replay with real NATS, PostgreSQL and OpenFGA. The prerequisite
internal reader landed in #653 at `f016778fcf0bfc4ed3dd50e469a9729a072f5912`.
Impact, list replacement, joins and screens remain later work. Live qualification: NOT RUN.

## Saved resolution audit checks

Organisation history returns the checked resolution metadata from the audit projection,
with `savedOutcome` separate from observed results and budget settlement. Conversation
history omits `effect.resolved` records, record `amountCents` and `savedOutcome`, and
row `reservedCents` and `settledCents`. It keeps the decision and execution outcome.
This response rule also applies to admins reading their own conversation history.
Current Owner/Admin and private-conversation checks are unchanged. Every list or detail
load finishes before one access check, including failed loads.
`test/audit/audit-resolution.test.ts` uses disposable NATS, PostgreSQL and OpenFGA to
check competing operators, strict attribution, replay, zero, bounded paging,
private conversation refusal and removal/demotion during successful or failed reads.
An ordinary requester and a demoted admin retain conversation access before and after
replay, without seeing resolution records or finance amounts. Admin list and detail
checks still require the full saved resolution metadata.
Slow reads with unrelated chat activity remain permitted. GET and replay append
no resolution or money event and make no upstream request.

## Bounded routine occurrence metadata

`GET /api/routines/:routineId/runs` uses `GroupOptions.db` and returns no-store pages.
The strict query accepts `limit` (20 by default, 1–50) and `continuation`.
The response contains `rows`, `next`, `sequence`, `generation` and
`executionAvailable: false`. Rows retain `occurrenceId`, `kind`, original `eventId`,
`position` and `recordedAt`. Runs add `slot`, `firedAt`, `startBy`, `activatedAt`,
`stopRequestedAt`, `finishedAt` and `outcome`. Missing lifecycle facts are null.
Lifecycle dates are saved event times; `activatedAt` records activation admission.
Skipped rows have `localDate`, `localTime`, `zone` and `reason`. Missed ranges have
`firstLocalDate`, `lastLocalDate`, `count` and `reason`; even a large range is one row.

The reader selects safe JSON fields explicitly and reads at most `limit + 1` indexed
rows. It reuses the signed cursor helper with a route, silo and routine binding;
the signed values carry the generation and last original position. Changed or foreign
continuations and rebuilt generations return 409 `{status: 'restart'}`.
Missing, lagging or locked projections return 503 `{status: 'unavailable'}`, never
an empty success. The checkpoint must cover the captured routine history position.
Routine-row and generation presence are checked, including for empty pages.

Page queries share a ten-second deadline. Routine history has its own ten-second
bound and supplies the saved event dates without changing projection data.
A final projection check has a two-second read deadline and runs before the existing
helper loads membership and ownership. A routine tail read within the original
history deadline includes reassignment saved during that database check. The helper
checks `read_metadata` once,
including after failed loading. Access refusal takes precedence over page errors.
No conversation enters this check. Ordinary chat activity cannot deny this read.
Definitions, custody, instructions, private links, results and money are excluded.
GET and replay do not read approvals, decrypt, append, schedule, wake or dispatch.

`test/routines/results/routine-runs.test.ts` uses disposable PostgreSQL, NATS and OpenFGA for paging,
compact ranges, first outcomes, replay, access changes, outages and private canaries.
A late terminal record for an older completed run preserves both first outcomes
and remains readable before and after a verified rebuild. Changed run bindings
still prevent access.
Prerequisites: #647 squash `1e4696d3bfe2cce7cc06bd3059c3a1cf5c803b65` and
fixed #652 squash `a474d9ad5dc931b0c41a3ab291c96da1ca9171f7`. The latter's failed-history
privacy check remains in place. Admin lists, attention, private results and execution
remain later work. Fresh-install qualification: NOT RUN.

## Approval reply evidence

The original call route uses [Tools](../../libs/tools/approvals/README.robot.md)
to read saved approval, permit and turn history before its
final participant access check. It uses no approval-card cache or audit read table.
Only the original requester can read a shared child call. The optional retained-call
reader has no production bridge source yet, so a production reply cannot be eligible.
The route neither appends nor wakes a bridge. It checks current access after every
history load, including failures. Removed and foreign callers receive the same
refusal for saved and missing calls. Authorised readers receive 503 for read failures.

The approval GET includes `toolReplied` from the models reader. It is true only when
the latest consumed permit has matching `adapter_response_received` evidence.
The saved state remains `outcome_unknown`, and retry permission is unchanged.
`test/tools/approvals/decisions/approval-retry.test.ts` covers adapter replies, uncertain
transports, missing evidence and mismatched approval or permit ids after restart.

## Current accounting beside saved resolution history

Part of #109, after #659 squash `8f3b2e8a88a2660297c7f88b5a3bf3ad12673cd5`.
Only organisation history detail adds optional `currentAccounting` to checked
`effect.resolved` records. List and participant history have no accounting progress.
The saved choice, actor, date, event position and command digest remain unchanged.

`readAccountingProgress` in `@opencrane/budgets-accounting/progress` reads the audit event by silo/event primary key and
joins the call by the exact silo/reservation primary key. The checked resolution
binding requires reservation id to equal permit id. Call permit and silo must match.
Version 7 or later of the model-budget projection is required. The call, checkpoint
and rebuild generation come from one SQL statement; all records in the page share
one two-second accounting deadline. Loading finishes before the existing single
access check, including failed loads. No write authority check is used.

`status: current` means this call row was read at `checkedAt`, with `sequence` and
`generation`; it never means this resolution caused settlement. `state: held` means
settlement is still pending. `unknown` can retain a disputed charge. No funds are held.
`settled` and `not_dispatched` describe accounting only, never execution or outside
success. Matching amounts or checkpoints cannot attribute a charge to a resolution.
Missing calls or a checkpoint behind the resolution give `applying`, without money.
Old, malformed or failed accounting reads give `unavailable`, without money.
There is no event-history or effect-list fallback. GET and replay never settle,
release, read an upstream service or dispatch work.

`test/audit/audit-resolution.test.ts` checks pending settlement, zero release, late and
conflicting evidence, exact joins, rebuilds, access changes during accounting reads,
and participant privacy. Overview, screens and fresh-install qualification remain
 outside this change; fresh-install qualification is NOT RUN.

## Own saved bearer profile read (Part of #49)

[Tools](../../libs/tools/accounts/README.robot.md#own-saved-profile-metadata)
reads profile status and earlier change results after Server checks the session.
`GET /api/my/tools/:serverId/profiles/:profileId` uses `memberReads` and returns no-store.
The verified organisation session supplies the member through the existing member lookup.
No owner parameter, query field or request body is accepted. The response strictly selects
`serverId`, `profileId`, `profileRevision`, `status`, `generation`, `adminBlocked`,
`serverAvailable` and `callsAvailable: false`. None matches substring-based RISKY_FIELD_NAME.
The route returns 401 without a session, 403 for foreign sessions or refused membership,
400 for extra or invalid input, 404 unknown for absent profiles and 503 for failed history.
Errors have fixed status values and no saved or upstream details.

`test/connections/access/connection-profile-read.test.ts` exercises the real route with NATS and OpenFGA.
It checks owner isolation, disabled reads without grants, removal during loading,
slow history, unrelated chats, strict output, private canaries and no appended effects.
Repeated reads rebuild the same exact history. Instance routes and their change-status
route are unchanged. The [account guide](../../libs/tools/accounts/README.md) covers
the member list, admin profile details and the original disable result.

## Original review receipt HTTP contract (P4-27 PR 7b; Part of #109)

GET `/api/org/integrations/:serverId/changes/:commandId` also recovers the original
saved review. The [models contract](../../libs/tools/catalogue/README.robot.md#original-saved-tool-reviews-p4-27-pr-7b-part-of-109)
lists its safe receipt fields and exact actor checks. The existing mode receipt
and separate availability object keep their shape. Unknown never permits a resend.

Successful review POSTs retain `status: appended` and the actual top-level
`sequence`, and add `receipt`. Stage B can still use that sequence for publication.
The publication POST and registration and instance recovery contracts are unchanged.
No GET discovers tools, reads credentials, sends configuration or starts outside work.

`test/tools/integrations/integration-changes.test.ts` covers a lost review reply, interleaved grants,
a later catalogue and review, server restart, projection replay, exact retry after
deduplication expiry, changed actor/payload/position, forged records and privacy.
It checks removal and demotion after both successful and failed loading, a finite
history deadline and one final access check without a write fence.

## Original personal connection receipt API (Part of #49)

`GET /api/my/tools/:serverId/profiles/:profileId/changes/:changeRef` uses the same
session, strict input and no-store rules as the profile read. Confirmed output contains only
`status`, `changeRef`, `eventId`, `eventType`, `recordedAt`, `sequence`, `action`,
`generation` and `identityStatus: unverified | verified`. Verified names successful
bearer identity evidence in that original save; it does not claim current usability. All names pass substring-based RISKY_FIELD_NAME.
Generation is null for owner revocation. The time and position belong to the original event.
Unknown returns 404 with only `status: unknown`; history failure returns 503 unavailable.
Neither proves non-application or permits resending. Current usability stays on the profile GET.
The separate instance change route keeps its existing contract.

`test/connections/profiles/connection-change-read.test.ts` covers lost save replies, later rotation/revocation,
reader restart after deduplication expiry, exact ownership, conflicting records, private
canaries in responses and captured logs, and membership removal during history loading.
Slow history uses its own deadline and unrelated chat activity does not refuse reads.
Admin and selection receipts, writes, broker, screens and live qualification remain later work.

## Bounded own routine list

`GET /api/routines?view=mine` returns no-store pages from `GroupOptions.db`.
The session supplies the owner; no owner parameter is accepted, even for admins.
The strict query accepts `limit` (20 by default, 1–50) and `continuation`.
Rows use the exact safe metadata schema from the detail reader, including retired
routines and `executionAvailable: false`. Instructions, results, custody and private
chat links are excluded from SQL selection and replies.

The response has `rows`, nullable `next`, `complete`, `sequence`, `generation` and
`executionAvailable: false`. Each request selects at most `limit + 1` owner-indexed
candidates, then loads at most `limit` routine histories. Denied candidates are omitted.
`next` advances past the last candidate, including denied candidates. An empty page
can therefore have a continuation. `complete` is true only when this page exhausts
the candidates without filtering any. False with null `next` means the final page
was filtered; it must not be presented as a proven empty inventory.

The signed continuation binds route, silo, member, view, limit, projection generation
and the latest projected position among this member's own routines. The existing
owner/position index supplies that position with a one-row lookup. Other owners'
routine changes and chat activity do not restart paging or change the returned
`sequence`. That field reports the own-routine position; the shared projection
checkpoint stays internal and is used only to detect projection lag.
Changed or foreign continuations and rebuilds return 409 `{status: 'restart'}`.
Missing, lagging or locked projections return 503 `{status: 'unavailable'}`.
The checkpoint must cover the captured routine position, including on an empty page.

Page loading has a ten-second deadline. Routine histories have their existing
separate ten-second bounds. Final generation, own-routine position and individual
candidate position checks share a two-second read deadline. Individual positions
catch reassignment before the projection has caught up. They compare against loaded
history, so repeated outcomes that leave the projected row unchanged remain readable.
Individual position lookup failures are considered only after permission is granted.
These reads use no write authority window. Each candidate's `read_metadata` permission
is checked once after loading. Current membership is checked
after successful or failed loading, including empty pages. Access refusal takes
precedence over page errors. Reassignment during loading restarts the page without
returning any protected rows. Admin permission never expands the owner filter.
GET and replay append nothing and do not decrypt, read approvals, schedule or dispatch.

`test/routines/availability/routine-list.test.ts` uses disposable PostgreSQL, NATS and OpenFGA. The preceding
run reader, including the older-run terminal retry fix, landed in #661 as
`c350940aac71e8851f9c076d176653737027e3f2`. Detail and run routes keep their access-first
errors. Admin lists are described below; attention, commands and execution remain later work.
Fresh-install qualification: NOT RUN.

## Original publication receipt HTTP contract (P4-27 PR 7c; Part of #109)

GET `/api/org/integrations/:serverId/changes/:commandId` also recovers an original
saved publication. The [models contract](../../libs/tools/catalogue/README.robot.md#original-saved-tool-publications-p4-27-pr-7c-part-of-109)
lists its selected fields and exact identity checks. Only the original human actor,
while still a current Owner/Admin, can read it. Another admin gets the same bare
Unknown as a missing reference. Unknown never permits a resend.

Successful publication POSTs add `receipt` and retain `status: appended` and the
actual top-level `sequence`. Interleaved events do not change that sequence into a
per-server count. The existing route already passes the helper's receipt through.
Publication progress, generic registration and instance status routes stay unchanged.
GET appends nothing and sends no discovery, configuration or provider request.
Removal or demotion during successful or failed loading denies access. IAM failure
returns a sanitised 503; responses and logs include no caught dependency errors.

`test/tools/integrations/integration-changes.test.ts` covers lost replies followed by withdrawal, changed
tools, another review and publication, restart and projection rebuild. It checks
original time and position, exact retry after the deduplication window, conflicting
identities and evidence, private canaries, final access and bounded history reads.
Fresh-install qualification: NOT RUN.

## Bounded admin routine list

`GET /api/routines?view=all` extends the list contract above. It uses the same
query limits, metadata schema, no-store replies and fixed errors. It selects up to
`limit + 1` candidates across owners within the configured silo, using the
`routines_silo_position` index. Retired routines remain readable. Private
instructions, results and run links are excluded. Execution remains unavailable.

The continuation binds the same route, silo, member, view, limit and rebuild
generation. For all, the position is the latest projected routine position in the
silo. For mine, it remains the latest position among the member's own routines.
Changing views cannot reuse a continuation, even when both pages contain the same
rows. Another owner's unreadable changes still leave mine replies unchanged.

Each candidate gets one `read_metadata` decision after loading. Its saved owner
must match the projected owner before the row is returned. Reassignment during
loading restarts the page without returning stale rows. Denied candidates reveal
no name, id or count; empty intermediate pages retain their continuation and have
`complete: false`. The final access check requires current saved Owner/Admin status
and applied IAM records before exposing any page or loading error. This includes
empty pages, failed queries and malformed rows. Demotion or removal refuses access
even when IAM still holds the old role. Reads use no write authority window and
never load conversations, decrypt, read approvals, append, schedule or dispatch.

Before permission is checked, candidate validation requires only the routine id and
position needed for loading and paging. Full modern metadata validation runs after
permission is granted. Legacy routines with `legacy-needs-migration` have no modern
definition and grant no read permission, so they are omitted without failing the
page or exposing an id or count. Their positions still advance the continuation;
any page that omits them has `complete: false`. The mixed modern/legacy HTTP test
checks readable rows, empty filtered pages, continuations and unchanged event history
before and after verified replay.

Based on #670 squash `84cbf5641aae5f5c6b75287584ed5608c8919901`, including its
owner-specific paging correction. Detail/run errors and the #661 terminal retry
checks remain unchanged. `test/routines/availability/routine-list.test.ts` covers both views, role loss,
filtering, continuation substitution, reassignment, unavailable projections, slow
history, ordinary chat activity and replay. Attention, creation, execution and
screens remain later work. Fresh-install qualification: NOT RUN.

## Bounded current effect pages

`GET /api/org/spending/current-effects` uses `integrations.modelDb` and
[`loadPage` from `@opencrane/models-spending-pages/current`](../../libs/models/spending/pages/src/current-effects-page.ts).
The strict query accepts only `limit` (default 20, range 1–50)
and opaque `continuation`. Replies are no-store. Rows explicitly select `permitId`,
original `position`, `payingGroupId`, `assistantId`, `reservedAt`, `heldCents`, nullable
`settledCents`, `state`, `conflict`, `budgetPosition` and `effectPosition`.
The reply adds checkpoint `sequence`, `generation` and nullable `next`.

Rows retain original call order. The `heldCents` field stays at zero. A saved
resolution without settlement stays pending. Conflicts can retain a reported charge.
No state proves outside success. Missing amounts are null, never invented zeroes.
There are no totals, private work fields, evidence payloads or new filters.

The route captures required global progress once before the bounded database read.
Capture and the three queries share two seconds; later chat activity is not chased.
Current event-backed Owner/Admin and IAM are checked once after loading, even on
failure. Reads use no write access check and load no conversation or effect histories.
Missing, old, lagging, malformed, replaced-during-read or locked projections return
503 unavailable. No fallback loads budget JSON or calls `listEffects`.

The [Models reader](../../libs/models/spending/cursors/src/current-effects-cursor.ts)
checks the signature for this route, silo, limit, generation and last position.
Altered, cross-route, cross-silo and rebuilt continuations return 409 restart.
Restart without a continuation. Pages describe current rows, not a frozen snapshot.
Other refusal codes follow the saved effect route. All errors contain fixed statuses.
GET and replay append nothing and make no settlement, release or upstream calls.

`test/budgets/spending/current-effects.test.ts` covers 63 permits across two payers and assistants,
old holds, pending/conflicting amounts, paging, access races, failures and replay.
The internal reader prerequisite is #663, squash
`3b623f52a841601a62c99629790cf4f2d08e0839`. Existing `/api/org/effects`, its web
consumer and saved `/api/org/spending/effects` retain their contracts. UI migration,
impact and root/routine joins follow later. Fresh-install qualification: NOT RUN.

## Original personal selection receipt API (Part of #49)

`GET /api/my/tools/:serverId/selection/changes/:changeRef` uses the profile reader's
verified organisation session, strict input, fixed errors and no-store response rules.
It accepts no owner, query fields or body. Bob and admins cannot read Alice's choice.
Confirmed output contains only `status`, `changeRef`, `eventId`, `eventType`, `recordedAt`,
`sequence` and `action`. Select also includes `profileId` and `profileRevision`; clear omits
both. All names pass the unchanged substring-based RISKY_FIELD_NAME check.
Missing or invalid evidence returns 404 unknown. History failures return 503 unavailable.
Neither permits resending. Membership refusal overrides loaded, missing and failed results.

`test/connections/profiles/connection-selection-change-read.test.ts` checks lost replies, later choices, restart,
deduplication expiry, later profile changes, grant loss, exact ownership, invalid history,
slow loading, removal during loading, private canaries and no appended effects.
Profile and instance recovery keep their existing contracts. Company/admin connection
reads, writes, broker and screens remain later work. Fresh-install qualification: NOT RUN.

## Personal key entry and review

The [personal-key API](../../docs/api/personal-keys.md) owns the review, save, selection,
recovery and notice contracts. `personal-key-routes.ts` calls
[savePersonalKey](../../libs/tools/accounts/README.robot.md#saving-a-personal-key)
with the authenticated member and the storage services.
[The chat route](src/integrations/access/personal-needs-route.ts) checks the session,
organisation and silo. [Tools](../../libs/tools/accounts/README.robot.md#missing-accounts-in-chat)
uses the same readers and builder as turn admission.
[Account setup](../../libs/tools/account-setup/README.robot.md) opens `CONNECTION_CUSTODY_FILE`
on behalf of Server. Its returned operations exclude the keyring, journal and
readers for access, refresh and revocation. Gateway and Ops open their own
stores. This limits which operations reach Server code within the existing
process. It makes no changes to mounting or process permissions.
Server and Models use `providerSecrets` from `@opencrane/secrets-files` for provider keys.
Bearer choices need no OAuth configuration. Keys never enter replies or request logs.
[Server startup](src/main.ts) [binds the store methods](src/runtime/account-settings.ts)
to their original receivers before building the HTTP service. `memberReads` carries the
[availability checks](../../libs/tools/accounts/personal/src/personal-connection-setup.ts) for
each form without either credential store. `personalKeySettings` supplies verification,
`stage` and the profile lock. `personalOAuthSettings` supplies the private attempt methods
for sign-in. When a form is unavailable, its route still checks membership if installed.
An inactive member receives 403 and an active member receives 503. Both forms return
503 if Server has no member directory. Renewal runs separately in the same process when
configured and retains its previous access to stored generations.

[Gateway dispatch](../agent-gateway/README.robot.md#personal-dispatch-startup) stays disabled without
a configured custody file. The private launcher passes the profile lock bound to its
separate database pool into `prepareListeners` before starting relays. Server gets
only the bound listener start operation. Its shared route settings exclude the
credential reader. Server and Gateway both prepare
[renewal](../../libs/tools/accounts/README.robot.md#personal-renewal)
with only the original clock, `head`, `readStream` and `append` from the
event store. The budget writer stays with the lease owner. When configured, dispatch gets a bound
`readAccessMaterial` operation and the profile lock.
It passes the settings reader and the
[renewal callback](../../libs/tools/accounts/personal/src/oauth-refresh-runtime.ts)
separately. Dispatch cannot stage, replace or retire credentials through that reader.
[Server](src/integrations/personal/personal-oauth-context.ts) reads the consent cookie
with the [Tools validator](../../libs/tools/accounts/oauth/context/src/personal-oauth-handoff.validator.ts)
and checks the current session before accepting the saved attempt.
The [personal OAuth API](../../docs/api/personal-oauth.md) defines consent, callback
and completion routes. [Server](src/integrations/personal/personal-oauth-routes.ts)
checks the session and request, sets the redirect and asks
[Tools](../../libs/tools/accounts/oauth/consent/src/personal-oauth-actions.ts)
to record the request, validate the reply and exchange its code. The claim is usable only by the original invocation. The server supplies its existing custody and lock to those
routes when configured. A missing account service or incomplete OAuth setup
prevents a new connection. My tools marks the row `unavailable` with
`setupRequired: true`, and chat uses `setup_required` for this notice. Saved
profiles remain accessible for revocation. When setup is available, My tools
returns `connected: true` for their current verified choice. An unavailable previous
OAuth choice returns `reconnect: true`. The server and models process call
[personalOAuthRefresh](../../libs/tools/accounts/personal/src/oauth-refresh-runtime.ts)
before turn preparation and tool authorisation, outside the
short access check. Status reads never refresh. Consent records whether the provider
supplied a refresh token. An account without one offers Reconnect after expiry.
My tools and chat notices accept `refresh_required` only as a connection status,
so expected OAuth expiry does not ask the member for a key. Tool offers and credential
release still require a newly verified, unexpired token.
Personal-key and needs refusals include a typed `reason`. Failure logs retain causal
order using only fixed diagnostic labels, including TLS and custody transport codes.
OAuth logs also distinguish callback state, handoff, exchange, identity and selection failures.
The underlying causes stay inside the server; replies still use the fixed `unknown` status.

## Explicit personal account choice through HTTP (Part of #49)

`POST /api/my/tools/:serverId/selection` uses the verified session member and exact Origin.
The body accepts only `action`, `connectionId`, `changeRef`, `expectedSequence`, and,
for select only, `profileId` and `profileRevision`. Queries and owner/silo/server overrides
are refused. The 24,576-byte limit admits the full 100-assistant list. Fixed parsing errors reuse
the instance POST pattern.
All replies use no-store. Invalid input returns 400, oversized input 413, no session 401,
refused access 403, stale or conflicting choices 409, and dependency failures 503.
No dependency cause is returned or logged. New field names pass RISKY_FIELD_NAME unchanged.

The exported `changeConnectionSelection` returns only the original `status` (selected or
cleared), `sequence` and `changeRef`. It loads history before the two-second write check.
Current access is checked once before returning a history error or retry conflict.
A removed member receives 403 even when their session and membership projection still
allow access. Tests cover conflicting retries and failed selection, server and profile reads.
Unknown appends stay unavailable. The existing selection receipt GET recovers a lost reply;
missing evidence remains unknown and never permits a resend. Exact retries retain the first
receipt after later choices and broker deduplication expiry. No provider, custody, release,
wake, automatic selection or company fallback is added. HTTP tests use disposable services.
Verified OAuth selection uses the optional trusted `memberReads.loadOAuthConfiguration`
loader; without it OAuth selection refuses. Personal select bodies optionally include
`allowedAssistantIds`, using the shared protocol selection schema. Settings reads return
the selected profile id and the saved list when present. Only the authenticated owner can change it, with one
conditional append on the existing choice stream. The shared models consent check
applies when tools and signed selections are prepared, and again at final release.
Older choices without a list allow only the owner’s personal assistant. An empty list
allows nobody. The choice revision still invalidates old passes. Receipt fields are
unchanged. See the [personal-key API](../../docs/api/personal-keys.md).
The runtime reads `MCP_OAUTH_CONFIGURATION_FILE` as a JSON object keyed by server id.
It rereads the current settings for each choice and personal tool offer. A missing or
changed record refuses use. No secret enters the offer. Company dispatch and live
qualification remain NOT RUN.

## Company opt-in read (Part of #49; P3-8 PR 7e)

The [API contract](../../docs/api/company-opt-in.md) describes the company
opt-in GET and POST route. Existing integration session checks supply the member and silo.
`integrations/company/company-opt-in-read.ts` loads exact event history with a shared
10,000 ms deadline before one `readActiveMember` admin check. Failed preparation
still checks membership. It reuses `foldCompanyOptIn` from PR #695 and returns only
`enabled`, `sequence`, `connectionId` and `registrationRevision`. These names do
not match the exact RISKY_FIELD_NAME expression in `security-rules.test.ts`.

`test/routines/delivery/company-opt-in-read.test.ts` uses disposable NATS, OpenFGA and PostgreSQL.
It covers current roles, stale membership projections, actor/silo overrides,
registration replacement, restart/replay, slow and failed reads, fixed errors,
no-store replies and private canaries in logs. Reads use no write authority check,
credential profile, selection, provider, release or dispatch path.
Fresh-install qualification and live company account use remain NOT RUN.

## Approval retry after an unsent refusal

The models process can now record trusted unsent evidence when HTTPS dispatch is
refused after its saved start or during budget admission. The existing approval
commands consume that evidence; HTTP approval schemas and access checks are unchanged.
The [models contract](../../libs/tools/mcp/sender/README.robot.md#approval-retry-after-an-unsent-refusal)
describes the exact bindings and one-second evidence limit.

`integration-access-gateway.test.ts` races two explicit retry calls after each refusal.
Both read the restored approval before either can consume it. Each HTTP response is
matched to its own saved decision by call id, including during a concurrent request.
A second pair of cases charges 300 ms per full member-history read. These reproduce
two 403 responses before the request-scoped history reuse and saved-state readback.
It checks one successful call, one refused call, one upstream send, two saved consent
uses, one budget admission and no later send. Free calls retain zero held and settled
cents. Missing/lost starts and incomplete observations keep retry unavailable.
The [receipt](../../docs/process/budget-approval-retry/receipt.md) retains the earlier
load failures separately from these checks. Fresh-install qualification is NOT RUN.

## Company opt-in write (Part of #49; P3-8 PR 4c)

`integrations/company/company-opt-in-write.ts` validates the exact Origin, path, empty query
and strict body, then calls [changeCompanyOptIn](../../libs/tools/accounts/company/src/company-opt-in.ts).
The shared route
supplies the signed session member and configured silo. Its 4096-byte body limit,
no-store hook and fixed parser errors cover both methods. The command loads history
before its two-second write access check. No additional access deadline wraps preparation.

The [API contract](../../docs/api/company-opt-in.md) owns the fields and status codes.
No event or dependency was added. Existing API field names avoid RISKY_FIELD_NAME;
security and authority tests are unchanged. The HTTP tests use disposable NATS,
OpenFGA and PostgreSQL. They cover roles, invalid input, stale positions, demotion
and registration races, slow history, private errors, restart and lost replies beyond
broker deduplication. Opt-in grants no account use; company selection remains unavailable.
Live company-account use and fresh-install qualification remain NOT RUN.

## Personal account revoke HTTP (Part of #49)

`POST /api/my/tools/:serverId/profiles/:profileId/revoke` accepts only `changeRef`
and non-negative integer `expectedSequence`. The route derives the owner from the
session and fixes the action to revoke. It uses `memberReads`, the selection route's
organisation, exact Origin and silo checks, a 4096-byte body limit and no-store replies.
Path and change ids use the existing bounded identifier schema; the router's own path
length limit also applies. Query fields and supplied owners or actions are refused.

The route calls `changePersonalConnection` once. The command prepares profile history,
then checks current membership once, including when preparation failed. A permission
refusal stays refused; the route does not repeat that check. The final freshness check,
two-second write deadline and conditional append still apply. Responses are
400 for invalid input, 401 for no session, 403 for access refusal, 413 for an oversized
body, and fixed 503 unavailable for command conflicts or dependency failures.
No dependency message is returned or logged. Success contains only `status: revoked`,
`sequence` and `changeRef`. Exact retries return the original receipt.

Recovery uses the existing profile `GET .../changes/:changeRef`. Missing evidence
remains 404 unknown, including after an uncertain append; it never proves non-application.
Revocation confirms only a local event, not upstream token revocation. This route has
no custody or provider dependency and does not run cleanup. Replay and receipt reads
release or delete nothing. Live qualification is NOT RUN.

`test/connections/profiles/connection-profile-revoke.test.ts` covers owner isolation, strict input, stale
revisions, original retries beyond deduplication, lost replies, unavailable appends,
invalid histories, removal during preparation and private canaries in failures.
It also counts permission checks after successful, failed, missing or stale
preparation, a denial followed by an OpenFGA outage, missing configuration and an
absent member lookup. The command tests cover malformed actors, final access changes
and expiry, and each original-event identity field during append readback.
Direct handler checks cover bounded, strict path parameters. HTTP tests also reject
each mismatched target field before append and race two requests against the same
saved revision, confirming one saved event and the same receipt.

## Admin personal profile metadata (Part of #49)

[Tools](../../libs/tools/accounts/README.robot.md#personal-profiles) loads the
profile page and checks current membership before returning it.
`GET /api/my/tools/:serverId/profiles` lists the signed-in member's personal profiles.
Valid bearer and OAuth profiles remain listed after revocation or an admin block.
The strict query accepts `limit` (1–50, default 20), `status` (all, saved or unavailable)
and a signed cursor. It never accepts an owner id. When the projection trails the
connection stream, the reader checks the unprojected records. Only a profile
creation requires inventory progress; selection and consent changes do not add
rows. The read loads exact profile, control, server and selection histories,
then checks current
membership once. A changed event position or projection generation returns 409 restart.
Missing membership returns 403; dependency failure returns 503. All replies use
`no-store`. The read makes no credential-store or provider call and returns no secret
reference or account data. Company choices are not in this personal page.
`test/connections/profiles/connection-profile-list.test.ts` covers owner isolation, 60-row paging,
bearer and OAuth lifecycle states, status, cursor changes, removal, an IAM outage,
a slow history read, concurrent revocation and replay. Live qualification is NOT RUN.

`GET /api/integrations/:serverId/members/:userId/profiles/:profileId` uses the existing
profile route's organisation session, member lookup, strict input and no-store replies.
Cookie roles grant nothing. Query overrides and GET body framing are refused.
The response has the own-profile eight-field allowlist plus `controlRevision`, the
member/server control stream sequence (zero when absent), for a later disable request.
The field names pass the unchanged `RISKY_FIELD_NAME` matcher. Errors remain fixed:
400 refused input, 401 no session, 403 refused access, 404 unknown and 503 unavailable.
No custody details or dependency errors enter replies or logs.

The [Tools account guide](../../libs/tools/accounts/README.robot.md#admin-personal-profile-metadata) lists the fields available to administrators.
`test/connections/access/connection-profile-admin-read.test.ts` checks access races, exact output, failed
loads, slow history, unrelated activity, lifecycle sequences and replay after server restart.
Own reads keep their existing behaviour. Live credential use remains NOT RUN.

## Original administrator disable status

`GET /api/integrations/:serverId/members/:userId/profiles/:profileId/disable/changes/:changeRef`
uses the same session, path, empty query and GET body checks as admin profile detail.
The models reader loads the exact profile and member/server control histories before
checking current admin access. An unproved result is 404 unknown, including after a
lost append reply. A failed dependency is fixed 503 unavailable for an active admin;
a removed or demoted admin gets 403 refused. The original actor sees the saved event
time and sequence with current block and profile status. No second command runs.

## Authenticated upload scans

The server issues the existing two-minute scanner pass with its deployed silo and
service identity. Each attempt has a fresh request UUID. Node HTTPS verifies the
configured CA and hostname, rejects redirects and sends bytes only after 100 Continue.
The complete attempt, including issuance, has 60 seconds; replies have 4 KiB.
The response must match purpose, silo, request, file hash identity, SHA-256 and count.
`SCANNER_MANIFEST_DIGEST` must name the reviewed scanner database manifest.
Without it, upload scans return the typed 503 before sending bytes.
It must carry strict clean/infected status, image/manifest digests and all three
database files with valid hashes, versions and build dates. The upstream update
check must be within 24 hours; expiry is capped by that check, the pass and two minutes.
The packaged server reads `SCANNER_APPROVED_MANIFEST_FILE` instead. It accepts up to
two hashes while the scanner is being replaced. After the access recheck, it reads
the approval again and checks expiry and unchanged bytes before storage.
Unknown responses produce a fixed scanner 503; verified infection retains rejection.
There is no browser proof, result cache or TCP fallback. Direct daemon tests keep
their adapter under test support; they do not qualify the authenticated deployment.
P5-6b PR 1 leaves image consumers, deployed entry/rotation and live checks for later.

## Bounded storage requests for object capture

The [Files storage client](../../libs/files/storage/src/storage.ts) keeps request
limits in an `AsyncLocalStorage` context per client.
`getObjectBounded(bucket, address, { signal, timeoutMs })` passes capture cancellation
through the SDK's region lookup and object download without changing another read's
limits. Ordinary requests have a 60-second absolute and socket timeout. Capture
also supplies its own total deadline. HTTP headers have a 16 KiB ceiling. All replies
except expected object downloads are collected with a 64 KiB ceiling before the SDK can buffer them. This includes
unexpected success statuses, such as a 201 response to bucket or object PUT.
Failures close the connection and reject the SDK's pending request, including when
reading a bad body already closed its socket. HTTP 503 keeps its existing safe error.
The storage fixtures withhold headers and send oversized or unfinished bodies;
they check socket closure. Object capture also checks that no descriptor remains.

`withBounds({ signal, timeoutMs }, operation)` carries the same limits through
bucket creation and restore writes. `endpoint` exposes the normalised origin for
source/target comparison. These helpers add no HTTP route or access decision.

## Personal recall qualification (P4-15 PR 5a, first part)

[Tool selection](../../libs/tools/offers/src/turn-tools.ts) requires qualification before `buildPrivateTurnRecallTools`
reads the catalogue or permissions.
[Recall qualification](../../libs/tools/offers/src/recall-qualification.ts) checks the exact
40-character `sourceSha`, SHA-256 `imageDigest` and non-empty `environmentId`.
Both runtime identity and evidence must come from trusted deployment code, never
from a browser, computer or model request. This is an internal contract, not a
public API or a receipt uploader. No production caller supplies these values yet.

The strict evidence object has those three fields, `result: PASS` and exactly
these passing checks. Each result covers all conditions in its row:

| Check | Required live evidence on the named source, image and host |
| --- | --- |
| `privateTurns` | Applicable private-process, RAM, swap/core and pinned Codex/gVisor checks |
| `nativeRecall` | A saved personal fact recalled through native Codex, real gateway/OpenFGA and current grants; answer absent from the request; volatile chat answer |
| `requesterIsolation` | Concurrent A/B canaries and later requester isolation |
| `sessionIsolation` | The same requester in two concurrent sessions with distinct callers |
| `invalidation` | Revoke, correct and forget stop affected work and refuse late replies |
| `unrelatedActivity` | Unrelated changes preserve turns and readers |
| `stopReconnect` | Stop, connection loss and reconnect clear old output without repeating work |
| `replacementReload` | Pod replacement and browser reload lose private output and old grants |
| `persistence` | Inspect PVCs, rollouts, caches, outbox, logs and dumps with live canaries and attempted persistence; shell, file and browser tools remain off |

Missing checks, unknown fields, non-PASS results and mismatched identities refuse
assembly. Repeat the same qualification, scope and caller checks after catalogue
and permission reads. This also prevents a changed scope from receiving a delayed
tool list. Existing requester, recorded turn, thread, grant and generation checks
remain in place. No fact read, event append or dispatch happens during assembly.

The synthetic evidence in `test/memory/tools/native/personal-recall-tools.test.ts` tests only the
decision. It is not a live receipt. Production still uses ordinary tool assembly,
which excludes memory. `mayOfferTurnTools` still refuses restricted turns, and
`memoryAdmission.state` remains disabled. The protected admission test is unchanged;
this narrower check does not replace its two complete qualification requirements.

Native launch, volatile delivery and automatic invalidation are still incomplete.
Fresh-install qualification and screen captures are NOT RUN. The
[receipt](../../docs/process/p4-15-pr5a/receipt.md) records the blockers and source checks.

## Personal remember preparation (P4-15 PR 4c)

`buildPrivateTurnRememberTools` prepares only the fixed `rememberTool` definition
exported by `memory/mcp.ts`. It shares recall's saved private-turn, caller, grant,
thread and generation checks, before and after catalogue and permission reads.
Only the requester's own person scope is accepted. Both requester and assistant
need current MCP-use grants. One exact definition and matching reviewed zero-cent
Allow policy are required. Changed definitions, duplicates, Ask and Block refuse.

The isolated-turn helper stays separate from ordinary personal tool lists.
It reuses `personalRecallQualified`
before and after catalogue and permission reads. Passing privacy evidence must
match the current source, image and host. Missing, failed, mismatched or changed
evidence leaves out remember. This evidence permits definition preparation only;
recall qualification cannot approve writes. The qualified recall helper still
retains its isolated-thread checks. Ordinary personal Memory turns offer the exact
reviewed Recall, Remember, Correct and Forget definitions. Public MCP discovery still
lists Recall alone. Personal writes use the private-key readiness check already used
for initial loading. The gateway retains its signed pass and one-use history checks.

The definition describes the existing strict `parseMemoryRequest` remember input.
The parser still enforces UTF-8 text and request byte limits. `remember` and the
complete same-scope lineage checks are unchanged, including source and stale
Correct/Forget refusal. Preparing definitions reads no facts, appends no events
and dispatches no work. Native forwarding, automatic storage, other operations,
team memory and fresh-install qualification remain NOT RUN.

Prerequisite merge SHAs: #737 `6cc9d0e87b9c1952e6115fc3d8349cf037f252ca`;
PR #744 `c0829cd0a2827439c796f9f909958633e2211ad3`.
Failing-first test commit: `eabb7f4ae`; 59 expected failures and one passing
production-disabled regression before implementation.

## Private catalogue approval during loading

`checkPrivateTurnTools` checks the exact list returned by the recall, remember, Correct or Forget
assembler. A WeakMap keeps its approval in RAM. Copying or serialising the list
does not transfer approval, and no caller or grant is added to the tool frame.
The saved approval includes the caller and every recorded grant field, including
the requester, assistant, thread and expiry. Each use repeats the privacy
qualification and recorded turn checks. Changes during assembly or discovery
refuse the list. The computer starts the native thread first. After the trusted caller records and
binds its real ID, assembly approves the list for that ID. The loader uses that
same bound thread for registry checks and native discovery. It refuses any mismatch. Production has no caller
for this preparation path, and native memory admission remains disabled.

## Exact personal memory invalidation (P4-15 PR 3d)

`@opencrane/memory-turn-privacy/withdrawal` exports `invalidateMemoryContext`. This internal command takes
conversation, turn, thread, input generation and a saved cause id. It derives the
requester, assistant, computer, generation, personal scope and loaded references from
saved chat evidence. It accepts versioned personal correction/forget events only.
`memoryReferences` must show that this exact event changes a loaded reference or its
dependency from current to unavailable. Both checks use the saved cause's timestamp,
so processing the cause after the old fact expires still records the same change.
Each addition is checked at its saved load time and scope position. An addition already
expired at that time needs no withdrawal and cannot block other loaded facts. This exception
requires the same saved revision and all its dependencies to be valid without expiry checks;
missing, changed or mismatched evidence still refuses. A later recall
can add facts written after the cause; those additions remain in replay and do not
need to exist before the cause. Unrelated changes save nothing.
Missing or mismatched evidence refuses. It reads no keys, facts table or permissions.
The former reader need not retain access for the server to withdraw use of that context.

The command reads history with separate ten-second deadlines, reloads chat evidence,
and attempts one conditional append with a two-second deadline. It does not create an
access snapshot: this operation only withdraws use, and grants no authority.
Recall or closure races return `reload_required`; callers must reload and reconcile.
An uncertain append returns `unavailable`. Repeating the same request recovers the
saved event id and input generation before reading memory history or checking expiry.
This also recovers a lost append reply after the old fact expires. A saved invalidation
never transitions twice.
The receipt confirms evidence only, not process termination or buffer clearance.
Replay retains all loaded references and creates no grant or Stop effect.

Tests: `test/memory/requests/memory-invalidation.test.ts`, plus the command-to-model/tool/renewal
case in `test/memory/dispatch/release.test.ts`. The existing fold and security suites cover
retained references and the unchanged event contract. No route or event type was added.
The invalidation tests use real NATS to check retries and delayed first attempts at
and after expiry, lost replies, and a competing recall with a newly written fact.
Native admission remains disabled. Subscriptions, expiry/access invalidation, Stop,
volatile delivery, native forwarding and qualified enablement remain later work.
Fresh-install live qualification: NOT RUN.

Prerequisites on main:

- #745: `d35b7957ff85fcc826a8ae6f1b7fbf020191ef94`.
- #762 (PR 4d): `b35059f91ea080e18541f2fa40cd13388a60a0d5`.

Read the accepted design section 2 and remaining row 3, the PR 3c review and
verification, PR 5a review, and PR 4d final reports and review/verification files.

Own checks on 27 October 2026: PASS, all 24 new tests twice, plus 146 supporting
checks in the full targeted run. PASS, unchanged event security, 460 tests once.
PASS: lint (including Knip), typecheck, check:events and lint:changelog.
Tests were committed before implementation. The participation-close regression
also failed before its fix. An earlier setup run lacked the pinned test gateway;
`npm run pretest` supplied it. Fixture parsing was corrected before the passing runs.
All suites used `nice -n 10`, one worker and disposable services. No full root suite,
dev stack or model call ran. Live qualification: NOT RUN.

## Stop after saved memory invalidation (P4-15 PR 3e)

`memory/turns/stop.ts` consumes `agent.memory_context_recorded` with `action=invalidated`.
It confirms the complete event against `readChatFacts`, including the silo, and
requires the saved personal session and invalidated status. It derives all target
fields from that saved record. No former-user permission check is needed to withdraw use.
The existing `invalidateMemoryContext` command remains the only decision/writer here.

The internal caller supplies `current(binding)`: a synchronous lookup of an already
connected turn, from trusted server state. Ordinary callers must return no turn once
that turn ends. The live bridge may set `pendingClearance` for an accepted private turn
whose computer has not yet confirmed reply removal. This permits withdrawal after
completion, but gives no permission to read memory, dispatch work or renew access.
It must never open a connection, start work or reconstruct usable authority from replay.
The reaction reads it after history and compares conversation, turn, requester, assistant,
computer, computer generation, thread and input generation. It sends without another wait.
The Stop frame carries the saved conversation, turn and thread. The computer checks the
thread before its existing synchronous cancellation and private-buffer clearance.
Each private generation uses a fresh thread, including after replacement.
Saved invalidation already prevents dispatch and renewal while interruption is pending.

Results are `sent`, `ignored` or `unavailable`. Sent means a frame was handed to the
connection, not that interruption finished. Repeated delivery may repeat Stop.
The computer shares access removal and interruption for that exact turn, including
when the native start reply is delayed.
It also clears the saved private reply if completion races with Stop delivery.
A failed ordinary interruption remains retryable; a failed private interruption
closes the private session. Transport/history failure returns no error detail and
creates no authority.
The live bridge caller is described below. Admission stays disabled. Volatile
server/browser delivery, native calls and fresh-install disk isolation remain unqualified.

Prerequisite merges: #762 `b35059f91ea080e18541f2fa40cd13388a60a0d5`;
PR #770 `807079af02bee23341762d47f41921f96a6e2a81`.
Tests were committed first in `03ef3a157`. A temporary no-op reaction and the unchanged
computer Stop produced six expected assertion failures; the temporary reaction was replaced.
`test/memory/context/memory-stop.test.ts` uses the real invalidation writer, NATS, computer bridge and
proxy controls. It checks isolated Stop, buffer clearance before cleanup, late output,
renewal, duplicate delivery, stale identity, disconnection and replay without execution.
Live qualification: NOT RUN. Own check results are recorded in the pull request.

## Saved memory delivery through the bridge (P4-15 PR 3f)

`memory/turns/bridge.ts` tracks accepted restricted private starts on each connected socket.
The requester and native thread come from `turnCommand`, not from report claims.
Completion does not prove that the computer has cleared an unacknowledged reply.
Each accepted turn keeps its own tracking, including after a replacement starts in the
same conversation. Duplicate report replay cannot create tracking. Closing the socket
clears it. No read restores execution.

`watchBridges` calls `assistantProcessor.pollMemory` every bounded poll, including when
ordinary work is unchanged or blocked. The lookup uses existing connected sockets only.
Each tracked session has at most one pending check. Conversation summaries have their own
ten-second deadline and retain only saved metadata. The input generation comes from the
validated memory history, which permits only one identity per turn. No facts are decrypted.

`stopInvalidatedMemory` accepts an optional `refresh` step after confirming conversation
history. The bridge uses it to check the current computer generation. A saved turn closure
does not cancel pending buffer clearance.
Its synchronous `current` lookup then checks the live tracked turn and socket. There is no
wait between that lookup and sending Stop. The reaction compares all eight identity fields.
A send never records termination. Later polls retry until the matching computer sends
`private_output_cleared`, or the socket closes. This text-free socket receipt names the
conversation, turn and thread; it is never saved as an event. It confirms that the reply
buffer was cleared and later private output was refused, not that interruption finished.
A receipt for another thread cannot discard tracking. The computer coalesces duplicate Stops.
Pending memory reads are not awaited by connection shutdown and cannot send after closure.
Dispatch, tool and renewal refusal remain decisive while Stop delivery is pending.

Prerequisite merges: PR #773, including fix2,
`6001ff63de066b8c464a7173493781e73f59c587`; PR #779,
`4a0fac39c6c42d23bdc0defb570c5c956c99ae75`.
Tests were committed first in `169b74d82`; the three initial delivery tests failed before
implementation. `test/memory/delivery/polling` uses the real recording bridge, computer
channel, NATS and invalidation writer. It covers delivery, isolated sessions, retry,
concurrent polls, replacement generations, history races, delayed Stop, replay and shutdown.
The completion-before-poll regression holds report acknowledgements, saves a real forget
invalidation and completes the turn before polling. It checks one Stop and no private text
on same-connection replay, both with and without a replacement turn. A delayed receipt
check keeps retrying until the exact thread confirms clearance. The original completion
regression failed before the fix: zero Stops and private text replayed on the same connection.
No event or HTTP API field was added; the event security naming rule is unchanged.
Admission remains disabled. The following section adds correction/forget detection.
Access/expiry invalidation, volatile server/browser replies and native enablement remain later work.
Fresh-install live qualification: NOT RUN.

## Owner routine Stop

`requestRoutineStop(store, binding, memberId, input)` accepts routineId, occurrenceId,
changeId, expectedPosition, expectedDefinitionRevision, expectedScheduleRevision and
expectedControlRevision. The reference uses `<routineId>:<unique-id>`. Current owner membership and exact IAM receipts are checked
before conflicts or receipts. Spending, tool and private chat rights are not required.
History has its own ten-second bound; the write watches only membership and ownership
for two seconds. Routine position protects against a concurrent owner change.
One conditional append saves `routine.run_stop_requested`. It keeps the due's run binding
and frozen revisions, using the current owner as actor. The schedule and active slot stay.
Exact retries retain the original request and receipt beyond deduplication expiry.

`test/routines/session/routine-session.test.ts` advances the test clock by three seconds during history.
The write must then receive a fresh two-second deadline. Compare the absolute deadline
with `clock + 2000`: subtracting fractional times can round the difference above 2000.
The `fractional-clock` case starts at 128000.004 ms and reproduces that rounding after
history advances the clock to 131000.004 ms. Both successful slow-history cases require
a saved owner Stop and refuse further session preparation. Expiry, membership removal
and owner changes still prevent the write. No production deadline changes.
[Own checks and the load runs](../../docs/process/evidence/ci-flakes-26.md).

`applyRoutineStop(store, silo, reference, actor, options)` is a separate internal operation.
The reference contains routineId, eventId and position. Only `enabled: true` without replay
allows effects. It verifies saved Stop, Pause or Retire evidence, actor/store/silo and the
allocated root's
conversation, turn and frozen people. It never uses the due's rootId as a budget id.
Missing allocation returns pending without creating a root. Retry after allocation or a
failed budget save uses the same reference. The first budget reason remains permanent.
Cleanup uses the same validated history as the owner command. A correctly bound repeat
completion for an older run cannot prevent Stop for the current run. The regression in
`test/routines/session/routine-session.test.ts` finishes two runs, claims a third, repeats the first completion,
then saves the owner's Stop and checks the budget record and retry after actor recovery.
Pause and Retire each save one lifecycle event, without manufacturing an owner Stop request.
Their `affectedRun` must match the run occupied before that event; current owner and
control revisions are checked against the preceding history. Sender admission reads the
prohibition before budget cleanup. Neither receipt proves termination.
`src/routines/delivery/routine-bridge.ts` tracks routine starts accepted on each socket. The ordinary bridge poll
matches the allocated budget root and frozen people to the accepted turn, thread and
computer generation before looking for saved owner Stop/Pause/Retire records.
It then checks the record with `readRootStopEvidence`, shared with budget cleanup,
and refreshes the computer's current generation before sending the existing targeted Stop.
The two-second interruption limit starts when the poll sees a matching saved prohibition.
Evidence validation and the computer check share a one-second deadline, leaving one second
for delivery. A timeout or read error still sends Stop to the already accepted turn on its
existing socket. This only withdraws execution; it grants no access or permission to resume.
Successful reads still reject mismatched evidence or a replacement computer generation.
The final send checks that the same turn remains tracked and the socket is open.
Late evidence results cannot send another Stop. Later polls retry failed sends or cleanup.
Completion keeps the accepted start details, turn and computer generation until the matching
`private_output_cleared` receipt arrives. That receipt confirms reply removal, not termination.
If clearance arrives first, tracking stays until an accepted terminal report arrives too.
Failed interruption cleanup therefore remains retryable after the reply buffer is cleared.
Receipts for another conversation, turn or thread cannot discard tracking. The same receipt
reaches both routine and memory tracking. Closing the socket clears its tracked turns.
Cold replay does not populate tracking or resend work. Execution remains disabled.
Routes, subscriptions and other lifecycle causes remain later work.
Tests in routine-session and routine-sender cover the real owner command, delayed cleanup,
allocation races, privacy, frozen people, retained holds and late integer-cent settlement.
Fresh-install/live qualification: NOT RUN. Part of #106, P4-24 PR 12b and PR 12c.

## Detect personal changes before clearing turns (P4-15 PR 3g)

The `memory/turns/bridge.ts` poll runs `@opencrane/memory-turn-privacy/watch-revisions`.
It derives the person scope, input generation and first load position from saved evidence.
It reads at most 128 scope events per turn per poll, with a separate ten-second deadline.
It keeps only a cursor between polls. New recall evidence resets that cursor to the first
saved load, so a competing recall cannot hide an earlier cause. Polling catches missed
notifications; no new subscription, connection, key read or model call is needed.

Only actual corrected/forgotten events reach `invalidateMemoryContext`. That command
checks the saved cause against all loaded references, including transitive dependencies.
An unchanged result advances the cursor. Failed reads, uncertain appends and competing
writes retry on later polls. The bridge rereads saved evidence before delivering Stop.
The existing exact generation checks and clearance receipts remain decisive.

An unrelated forget returns `unchanged` even if its target had already expired.
The writer validates saved history and every addition at its load time before deciding
whether the cause changes any loaded reference. A change that needs invalidation still
requires its target to have been current immediately before the cause. Refusals do not
advance the cursor. The delivery regression checks an expired unrelated forget followed
by a loaded fact's forget, cursor progress, one saved invalidation and Stop, and removal
of completed private output before replay.

The writer now also permits withdrawal after completion or conversation closure.
It retains all references and the ended status. Replay accepts the saved withdrawal but
cannot load more memory, restore execution or produce a Stop. Another invalidation cause
cannot create a second record for that context. An exact retry recovers its saved result.
No event or public API field, dependency or access stream was added.

Tests in `test/memory/delivery/polling` and `test/memory/delivery/access` run through `assistantProcessor.pollMemory`, with real
NATS and recording bridge sockets. They cover correction, forget, transitive dependencies,
independent requesters and sessions, completion with an unacknowledged reply, replacements,
paged catch-up, failed reads, append uncertainty, recall/closure races and replay.
`memory-invalidation.test.ts` checks withdrawal after a competing completion.
The clearance receipt tests remain in place. Admission stays disabled.
Access loss, browser reply delivery and native launch remain later work.
Fresh-install live qualification: NOT RUN.

## Withdraw expired loaded memory (P4-15 PR 3h)

Part of #97. Personal bridge polling now calls `invalidateMemoryContext` without a
`causeId` to check expiry. The strict input accepts only the saved turn identity and an
optional correction/forget event id. Caller clocks, references and reasons are refused.
The server derives `expired` from each saved load's scope position and event time.
It uses `memoryReferences` on that same history at load time and at the current time.
An addition already expired at load time needs no invalidation. Checking that same history
without expiry must still prove its revision and dependencies; uncertain evidence refuses.
For an addition valid when loaded, a later failure on the same history
proves expiry of that revision or a transitive dependency. Later live recalls cannot
hide older dependencies; pinned facts still obey an explicit expiry.

History has a separate ten-second deadline before the conditional append. A deterministic
invalidation id recovers a lost append acknowledgement before reading memory history.
Only one durable invalidation can withdraw a generation; competing recalls or completions
require reconciliation. The first saved correction or expiry remains authoritative.
Completion retains its ended status and full reference set. Pending private output still
receives the existing exact-thread Stop and clearance checks. A timeout never confirms
clearance. Offline replay reads saved evidence without consulting the clock or starting work.

The initial boundary regression failed before implementation. The bridge regressions also
failed before polling was added: no Stop arrived and completed private text replayed.
Controlled clocks cover direct and transitive expiry at the exact boundary, delayed detection,
clock rollback, lost append acknowledgement, restart, competing correction and recall,
unrelated expiry, pins and completed output with a replacement thread. Existing dispatch,
renewal, recall-release and history-failure tests cover refusal at use.
No event field, dependency, scheduler, native tool or admission change is included.
Fresh-install/live qualification: NOT RUN; memory admission remains disabled.

Recall validates every addition and dependency with one clock reading and saves that
time in its load event. It still checks again after the append before releasing any text.
Tests retain an addition saved at expiry, then forget an earlier loaded fact. Polling
records withdrawal and clears completed private output while preserving a replacement
thread. Cold replay retains all references and grants no execution. A separate real recall
test checks the one-millisecond boundary and refuses text after expiry.

## Personal Correct preparation (P4-15 PR 4e)

`buildPrivateTurnCorrectTools` shares the remember builder's saved requester, scope,
turn, thread, caller and grant checks. It requires matching source/image/host privacy
evidence before and after catalogue and permission waits. Only the exact built-in
`correctTool` definition and one reviewed zero-cent Allow policy can be prepared.

The definition matches `libs/tools/mcp/policy/src/mcp.ts`'s `correctInput`: target id and
expected revision, full replacement fields, dependencies and recall proof. It has
no sources override. Complete same-scope dependencies exclude the target itself;
the existing target proof covers that revision separately. Preparing the definition
reads no facts, appends nothing and gives no permission to execute Correct.
`checkAgentChange` validates this evidence; the personal Correct command below can save it.
Public discovery lists recall alone.

Tests: `personal-correct-tools.test.ts`, computer `private-thread-loads.test.ts` and
`codex-config.test.ts`. The native test uses synthetic qualification and recorded-turn
evidence, with real pinned Codex discovery and no model turn. Forget preparation is
described below. Native execution, multiple-tool lists and production launch remain
later work. Memory admission stays disabled. Fresh-install/live qualification: NOT RUN.

## Routine calls before Stop cleanup (P4-24 PR 11a)

Part of #106. The models process now checks saved routine prohibition directly.
`applyRoutineStop` remains separate cleanup; delaying it grants no dispatch permission.
`test/routines/session/routine-root.test.ts` prepares, allocates and admits through the existing
internal commands, then tests real decisions and a recording MCP server. These fixtures
enable no route, scheduler, company call or automatic routine execution.

## Routine pause after owner removal

`pauseRoutineAfterRemoval(store, silo, input)` is internal and saves one conditional
`routine.paused` with source `access`, reason `owner_removed` and the server system actor.
Input names routineId, occurrenceId, expectedPosition, the three expected revisions and
`cause: { eventId, position }`. The cause must be an exact saved member removal after
this occurrence and any recorded activation admission. Its preceding membership admission
must equal the frozen ownerAdmissionId. A later rejoin does not erase that removal.
Changed owner or revisions refuse.
Routine history loads before the small member stream; only that member stream enters
the two-second write check. No IAM, spend rights or removed-owner impersonation is needed.
A deterministic command id recovers the same receipt beyond deduplication expiry and restart.
The saved pause precedes separate budget and bridge Stop operations. Their existing checks
retain the allocated root, held cents, late settlement and exact private-thread clearance.
Unavailable services alone are not removal evidence. Replay only rebuilds the paused state.
No subscription, route, scheduler or automatic execution is enabled. Other access causes,
company profiles and fresh-install live qualification remain NOT RUN in this slice.

## Routine Stop after a denied or expired Ask

Part of #107. Prerequisite: #802 merged as `5b5d82b68`.
`stopRoutineAfterApproval(store, silo, input)` saves one conditional Stop for the occupied
occurrence. Input names routineId, occurrenceId, expectedPosition, the three expected
revisions and `cause: { eventId, position }`. Only an exact saved owner rejection or
saved expiry of a 15-minute Ask is accepted. Verification uses event reads, never
`readApproval`, credential access or review decryption. The request must match the
trusted routinePreparation, frozen owner/assistant/payer and admitted allocation.
The first Stop survives competing causes, lost replies and restart. It keeps the schedule
and occupied slot. Budget cleanup and connected-thread interruption remain separate;
cleanup failure cannot restore dispatch or enlarge the allowance. Replay starts no work.
The credential-free fixture proves termination only, not a company account review.
Company Ask creation/use, offline expiry discovery, firing and live qualification are later.

## Governed personal corrections (P4-15 PR 4f)

Part of #97. Prepared Correct calls reuse `@opencrane/memory-changes/correct`, its journal, shared fact
lock, key custody and conditional append. Keep the original signed write authority,
target proof and every other loaded reference. Preserve sources. Before publication, check
expiry, revision keys and the replacement's dependencies. The publication callback also checks
only later conversation rows against the complete loaded evidence, using the original deadline.
Saved membership is checked before fallible access reads and again if those reads fail
without establishing a refusal. Correct and Forget preserve confirmed refusals before any
further membership read. A later dependency failure cannot replace a refusal with an unknown result.
A saved removal keeps its `MemberAccessRefused` error through returned or thrown append failures;
the failure path does not repeat the permission check. Events record agent/requester and
conversation/turn/request with reason `contradiction`. Obsolete context refuses the next dispatch.
`GET /api/memory/:scopeId/agent-changes/:commandId` reads only the owner's original agent
correction or Forget receipt. It never searches human commands, resends work, creates keys or decrypts
text. Uncertain agent commands refuse replacement bodies; recovery uses status reads.
The [Memory tool suite](test/memory/mcp/README.md) covers gateway calls, replay, races, recovery,
prepared reads and refused evidence/access. Test-first commits: `9db1037f7`, `cb7e6b22d`,
`62730876a`, `63fd022a4`. Native launch/admission stay disabled. Live qualification: NOT RUN.

## Personal memory access withdrawal (P4-15 PR 3i)

Part of #97. The existing connected-memory poll calls `invalidateMemoryAccess`.
It derives the person scope and all identity fields from saved preparation. The
internal command accepts only the existing conversation, turn, thread and input
generation identifiers. It records the existing `access_changed` reason once.
It shares conditional append, conflict handling and lost-reply recovery with expiry
and correction withdrawal. Competing recalls retain every loaded reference.

[The access check](../../libs/memory/turn-privacy/src/access-loss.ts) first reads saved membership with its own history deadline.
Lost membership needs no permission service response. The command checks that the
member and ownership stream positions are unchanged before confirming that loss.
For an active member, it reads chat history and prepares IAM receipts before starting
the two-second access check. It reuses typed permission denials, saved grants and
active membership checks. Only small access streams are watched. A confirmed permission
denial takes priority over another unavailable permission result. A saved inactive
assistant also confirms access loss, including when the saved requester was removed.
An IAM outage alone, missing receipt or access change during checking returns unavailable.
It neither records a revocation nor authorises use. Later polls try again.
The access-loss helper excludes `AuthorityRefused('IAM projection behind')` from
confirmed loss. That error stops a decision but proves only that a receipt is missing.
The lag regression keeps the reader open and saves no invalidation even when every
grant remains present. After receipts recover, the same check returns `unchanged`.

The existing exact-thread Stop and clearance receipt remove running and completed
private output. A completed context keeps its ended status and loaded references.
Cold replay grants no execution. Other requesters, sessions and replacement threads
keep their own identity. Unrelated events do not close readers.

Tests use real NATS and recording computer bridges with controlled IAM responses.
They cover membership and both required grant types, completed output, replacements,
IAM lag/outage, delayed history/receipts, changes during checks, lost append replies,
competing expiry/recall and replay. The earlier cursor and expiry regressions remain.
Completed-output regressions cover a confirmed denial alongside an unavailable check,
saved member removal alongside an unavailable assistant permission, and assistant
deactivation both alone and with saved member removal. They require one
Stop, the exact private-output clearance receipt, no private-text replay, and one saved
`access_changed` record while retaining the ended status and loaded references.
A separate completed-output case requires no Stop or saved withdrawal when permissions
are unavailable without a saved denial.
No event or HTTP API field, dependency, routine file or loader changed. Browser
reply delivery, group/notes withdrawal and native launch remain later work.
Admission remains disabled. Fresh-install live qualification: NOT RUN.

## Personal Forget preparation (P4-15 PR 4g)

`buildPrivateTurnForgetTools` reuses `buildPrivateMemoryTools` and its saved person
scope, requester, private turn, caller, grant and generation checks. Matching source,
image and host evidence is required before and after catalogue and permission waits.
Only the exact built-in `forgetTool` definition with one reviewed zero-cent Allow
policy is accepted. Its strict fields match `forgetInput`: `scopeId`, `commandId`,
`memoryId`, `expectedRevision` and `recallProof`. Replacement and source fields are refused.
Approval remains on the original list in RAM and is checked throughout discovery.
Preparing a definition reads no facts, appends nothing and creates no keys.

The native loader accepts this single definition on the fresh thread returned by
Codex. Public discovery remains recall-only; ordinary assembly excludes private tools.
The governed backend can save Forget as described below. Production callers,
multiple-tool lists and enablement remain later work. Admission remains disabled.
Tests use synthetic qualification and saved-turn evidence; network-disabled native
discovery starts no model turn and installs no call grant. Live qualification: NOT RUN.

Own checks on 28 October 2026: PASS, 467 targeted tests twice, including
`personal-forget-tools.test.ts`, the three other personal tool builders, ordinary
turn tools, private loading and native discovery. PASS, two selected MCP backend
Forget refusal/input checks and 460 event security rules. The initial test commit
failed before the definition, builder and loader support were added.

## Internal admin safety pause

Part of #107. `pauseRoutineAsAdmin(store, binding, memberId, input)` uses the same
strict input and receipt as the owner pause. It checks routine metadata permission,
current active Owner/Admin membership and applied IAM receipts before exposing a
conflict or retry receipt. It never uses owner manage permission or private chat access.
Routine and member history load before the two-second write check. Only the small
member and ownership streams enter that check; the routine uses conditional append.
One `routine.paused` records source `admin`, reason `admin_requested`, the actual actor
and occupied `affectedRun`. The definition, owner, payer and frozen run stay unchanged.
Exact retries recover after deduplication expiry and restart. Changed intent conflicts.
Budget cleanup and bridge interruption use the existing saved-evidence reader, including
historical admin authority. Demotion after the pause cannot undo that prohibition.
The focused command, root evidence, routine-session and routine-sender tests cover
refusals, races, restart, uncertain holds, late settlement, delayed cleanup and private
thread interruption. Replay sends nothing. Execution, routes, admin retirement,
occupied-run reassignment, resume and company calls remain disabled or unbuilt; live qualification is NOT RUN.

## Governed personal Forget (P4-15 PR 4h)

Part of #97. Prepared calls use `@opencrane/memory-changes/forget`, the human command's fact/command
locks and one conditional append. Agent command ids are separate from human ids.
The backend requires the target proof, complete loaded evidence and both parties'
read/write grants. History and IAM receipts load before the original signed deadline.
Final checks read only later conversation events and retain that deadline. They reject
changed evidence, ended turns, expired references and saved membership removal.
Forget checks target metadata without decrypting text or requiring its revision key.

The existing tombstone hides the fact and its dependent facts before replay decrypts
anything. Reactions perform cleanup and exact-thread invalidation. Acceptance reports
hidden and cleanup-pending; only saved completion confirms erasure. Failed cleanup
reports unavailable. Agent status reads recover the original id without resending,
decrypting old text, creating keys or starting any work. Human semantics stay unchanged.
Native admission and shared writes remain disabled. Live qualification: NOT RUN.

## Finish one stopped routine occurrence

Part of #107. `finishRoutine(store, silo, input, options)` is internal. It requires
`enabled: true` and refuses replay. Input names routineId, occurrenceId and the exact
terminalEvidence eventId and position. Saved routine history supplies the frozen run;
budget history supplies its separate allocation and permanent Stop. Allocation must
follow the claim. The server-recorded start and closure must match that allocation,
the frozen people, message, private thread and computer generation at both records.
Any descendant admission for that root refuses, including an admission whose delegation
agreement has not yet been saved. Stop, timeout, socket loss, output clearance and an
agent completion report cannot replace the native closure. The closure must
carry `nativeTermination: turn_completed`, copied from a matching native terminal
reply, including normal completion before the bridge polls a saved Stop. Both failed
and completed closures finish the stopped occurrence as interrupted. A transport failure,
cancellation request or admission refusal has no such
evidence. Older closures without it remain insufficient. Process-exit reporting is
not added; an unconfirmed disconnect keeps the occurrence occupied.

History has a separate ten-second limit. Before publication, the command reads only
new budget and computer records within two seconds, outside access streams. It refuses
a changed allocation for this root or turn, activity on this root or private thread,
and computer lifecycle changes. Neighbouring allocations, settlements and chats do
not refuse completion. A proven unsaved publication conflict retries after checking
new routine records, using the same event identity and original two-second deadline.
An uncertain publication is never retried. One existing routine.run_finished records
interrupted and the exact closure reference. Concurrent calls, lost replies and retries
after duplicate expiry or restart retain the first outcome. Schedule state, the stopped
root, uncertain holds and late settlement remain unchanged. Old closure evidence cannot
finish a newer occurrence. No route, subscription, wake or dispatch is added.
The models process now invokes this command through the saved Stop reaction described below.

`test/routines/results/routine-finish.test.ts` uses real NATS and disposable PostgreSQL. It checks recovery,
identity refusals, withheld process exit after timeout or disconnect, neighbouring
activity, publication conflicts, execution races and two projection rebuilds with 210 held cents and
late settlement. Execution stays disabled. Tree and success completion remain later work.
Fresh-install live qualification: NOT RUN.

## Finish one confirmed company call

`finishRoutine` accepts `successEvidence`: the upstream request id, private tool
result reference and reservation id. It needs the exact native closure and one
`turn_ended` root Stop naming that closure, with no routine Stop or pause.

The command reads exact decision and private conversation histories before the
two-second write check. A models Allow decision with reason `approval_used` binds
the frozen owner, company account, profile, root, turn and payer. Its approval
correlation must match the credential release. A received upstream response and
completed private tool record must name that call. The response must be saved after
the Allow decision in the same decision stream. The company tool permit has no
spending hold. One rooted model reservation must match the frozen turn and payer,
and its own permit must settle. The finish saves only a result reference, zero held
cents and full settled cents. A correction to that reservation's settlement during
publication refuses success. Unrelated settlements do not prevent publication.
Uncertain work or money keeps the slot occupied.

There is no production success caller or company sender. The public run list stays
metadata-only. Replay never calls this command.
`test/routines/sender/routine-sender.test.ts` joins the saved due, final release, scripted native
start, company records, rooted settlement and native closure before calling finish.
It checks repeated finish calls, private access for another member, missing proof
and payer or assistant ceiling changes at the final release. The test switch remains
off in production.

## Personal memory preparation membership (P4-15 PR 4i; Part of #97)

`chat/personal-memory-tools.ts` supplies `preparePersonalMemoryTools`. Trusted server
code supplies the real event store, same-silo OpenFGA binding and the existing private
turn inputs. The operation selects one existing recall, remember, correct or forget
builder, or uses `all` to prepare all four together. There is no caller-supplied
permission result or production caller.

Saved active membership precedes catalogue and permission reads. The builder keeps
its qualification, own-person scope, recorded turn, caller and generation checks.
The adapter checks membership and both MCP-use permissions once per attempt. It
requires applied membership, tool grant and relevant team-stream receipts. It keeps
the captured access positions and a single ten-second read deadline across waits.
It reads no conversation history and starts no two-second write check.

After waits, changed access or expired reads return no tools. Saved membership loss
throws `MemberAccessRefused`, including when another dependency fails. An established
refusal is never replaced by another membership read. Successful preparation returns
the original approved array, preserving the existing RAM approval identity. No fact
is decrypted, event appended or native process started. Backend per-call checks and
production admission are unchanged.

`test/memory/tools/admission/personal-memory-tools.test.ts` uses disposable NATS and OpenFGA. It covers
removal before outages, stale IAM, missing and late receipts, owner operations, admin
scope and demotion, changed access during waits, unchanged chat/upload activity,
original approval identity and no effects. Qualification values in these tests are
synthetic. Fresh-install qualification and live native delivery are NOT RUN.

## Routine pause after assistant deactivation

`pauseRoutineAfterDeactivation` is an internal command in `src/routines/restrictions/routine-assistant-pause.ts`.
It accepts routineId, occurrenceId, expectedPosition, the three expected revisions and
`cause: { eventId, position }`. It derives the assistant from the occupied run and verifies
that exact saved `assistant.settings_changed` with `active: false`, after due and admission.
It saves one `routine.paused` with source `access` and fixed reason `assistant_inactive`.
Routine history finishes before the two-second write check watches only the assistant stream.
Changed positions or an expired deadline refuse publication. A saved pause survives retries,
deduplication expiry, restart and later reactivation. Identity, schedule and money stay intact.
The existing `applyRoutineStop` and bridge reader validate the same cause for cleanup.
Tests: `routine-assistant-pause.test.ts` and `routine-assistant-evidence.test.ts`.
No route, subscription, scheduler or execution switch is added. Live qualification: NOT RUN.

Validation on 29 October 2026, code at `9e1a3afc3`, on the shared development host:

- PASS: both focused assistant-pause files, 42 tests twice, using disposable NATS.
- PASS: 76 existing root-stop evidence tests and 460 event security tests. PostgreSQL
  used a disposable database; its container and volume were removed afterwards.
- FAIL: unchanged routine-sender tests, 62 passed and 23 failed. Eighteen failed during
  computer preparation, four while waiting for service outcomes and one on a NATS
  authentication timeout. Their cause remains unproved; no retry was run.
- PASS: typecheck after correcting fixture types; code lint after rechecking those
  fixtures and the rebased decision file; dependency checks, Knip, documentation,
  links, fixtures, licences, changelog and event catalogue checks. Earlier full runs
  read older fixture and decision code and failed; their errors were rechecked.
- NOT RUN: full root suite and fresh-install live qualification. Execution stays disabled.

All lint, typecheck and test commands used `nice -n 10`. Logs are in
`/tmp/p4-24-pr12g-*.log` on that host. The broader test failure prevents a source-ready claim.

## Combined personal memory preparation (P4-15 PR 4j)

Part of #97. `buildPrivateTurnMemoryTools` uses the existing private approval checks
and returns one bounded `memory/server` catalogue. It selects recall, remember,
correct and forget in that order. Each definition must equal its built-in definition,
with matching discovery and policy revisions, reviewed zero-cent Allow and both
requester and assistant MCP-use permissions. Missing, Ask, Block, paid, unreviewed,
duplicate or altered operations supply no definition. Foreign tools are never selected.

Assembly reads the catalogue once and checks each subject once. It retains the
48 KiB tool and 120 KiB turn byte limits, including JSON encoding. Qualification,
recorded turn, caller and generations are checked again after waits. Approval remains
in RAM on the original list and caller identity; a copy or changed list is refused.
Single-tool exports remain available. Use `preparePersonalMemoryTools` with operation
`all` for combined preparation through the saved-membership adapter. It reads saved
membership before the catalogue and IAM, makes one membership decision and checks
each MCP-use permission once. Saved removal takes precedence over dependency failures.
Changes to access during reads refuse the list; unrelated chat and upload activity
leaves it usable. The same ten-second read deadline and original approval checks apply.
Ordinary assembly, public discovery, backend writes and production admission are unchanged.

`personal-memory-tools.test.ts` checks combined removal, demotion during waits,
dependency failure precedence, refused MCP-use permissions and unrelated activity.
`private-memory-catalogue.test.ts` covers ordered and partial selection, refusals,
byte boundaries and stale preparation. Computer tests load the complete catalogue
through the real proxy and pinned native discovery without calls. No event or API
field or dependency was added. Fresh-install qualification and live native calls are NOT RUN.

## HTTP dependency patches

Fastify is pinned to 5.12.6 (MIT). The shared lockfile also updates fast-uri
to 3.1.9 and 4.2.3 (BSD-3-Clause). Registry metadata and installed licence
files were checked. The [audit notes](../../docs/process/npm-audit.md#29-october-2026-update)
record the affected paths and the decoder override.

## Paused routine reassignment

`reassignRoutine(store, binding, memberId, input)` is internal and has no route.
Input: routineId, changeId (`<routineId>:<unique-id>`), ownerId, expectedPosition,
expectedDefinitionRevision, expectedScheduleRevision and expectedControlRevision.
Current admin metadata access and applied receipts are checked before any receipt
or conflict is returned. The recipient needs current membership/admission, an active
team assistant with the same payer, group memberships and applied IAM receipts.
History loads before the original two-second write check over small access streams.
One conditional `routine.reassigned` changes owner/admission and advances definition
and control revisions only. It remains paused. Occupied runs refuse even after Stop.
All other settings and saved instructions stay unchanged. Existing IAM and
projection handlers apply the saved event; original completed runs stay private.
Identical retries recover the receipt after current authority checks, including after
the new owner retires the routine. Paused status and absence of an occupied run are
required for a new reassignment, after checking for a saved matching receipt.
The admin check precedes routine-access preparation, so a saved demotion still returns
`ReassignmentRefused` when ownership history fails. Permission is not retried on failure.
Changed retries conflict. There is no broker, wake, credential release, budget action
or execution switch.
Checks and limits: [build record](../../docs/process/p4-24-pr12h/README.robot.md).

## Initial personal load gate repair

[Initial delivery](../../libs/memory/initial-delivery/README.robot.md#initial-delivery)
accepts the turn identity and refuses caller-supplied evidence of readiness.
Check saved membership before the private keys and keep permission results
only for this load. A confirmed membership removal takes priority over a
failed permission request.
See [the initial-load contract](../../docs/process/p4-15-pr5d/README.robot.md).
Delivery remains disabled. Fresh-install native qualification: NOT RUN.

## Shared memory runner assertions

Part of #97, P4-15 PR 5j. `scripts/private-memory-qualification/memory-journey.ts`
supplies the existing invalidation suite and image-owned runner with the same setup
and assertions. Server tests import this shipped helper; no test folder ships in the image.
The runner supplies deployment encryption and unique identities. Server assertions
are PARTIAL evidence only; native delivery and admission remain disabled.
See the [runner contract](../../scripts/private-memory-qualification/README.robot.md).

## Initial personal memory release

Initial-load refusals log `memory.initial_refused` with a fixed reason and the delivery
stage. The log excludes exception text, facts and credentials. Wrapped refusals keep
their underlying cause internally.
The final release checks name missing load evidence, changed access, expiry,
changed references and consumer refusals separately. Frame-size and recall-bridge
refusals keep their safe reason through that wrapper.

The server reads stored grants before starting the final two-second delivery check.
That final check still validates access positions, current facts and private keys.

`prepareInitialMemory().consume` checks only new access, scope and turn events through
each relevant stream’s final read, including events saved after the global position
was captured. A relevant access or turn change refuses delivery. Scope changes
update the selected-reference check. It reuses `changesDecisionActivity` to ignore
ordinary messages, files and other turns. Full histories still load before the
two-second check. Qualification and reference expiry are checked synchronously after
the last awaited read. The retained block is removed immediately before calling the
consumer. A failed validation can retry with all checks repeated, but concurrent
consumers and failed or lost consumer replies cannot resend.
See [the delivery contract and checks](../../docs/process/p4-15-pr5f/README.robot.md).

## Recorded memory isolation checks

The invalidation tests and packaged qualification runner both call
`memoryJourney.isolatedContext` in `scripts/private-memory-qualification/memory-journey.ts`.
It checks Correct and Forget beside an unrelated loaded context, for the same
requester in two sessions and for two requesters on one assistant and computer.
The other context must retain its saved state, including after a fresh event read.
The runner records PARTIAL; native isolation and full qualification remain NOT RUN.
The server's runtime behaviour and authority checks are unchanged.

## Assistant file publication

Part of #850. Completed turn reports can include bounded artifact metadata. The server
checks the report's requested conversation and author before pulling bytes.
[Server](src/files/artifacts.ts) supplies the WebSocket reader.
[File submission](../../libs/files/submission/src/assistant-file.ts) verifies the
size and digest before applying the usual upload and access checks. Stable request ids
keep retries from creating extra cards. File records carry an optional `turnId`; these files
are not delivered back to the computer. `agent.file_changed` names the downloadable upload
or carries a fixed refusal reason. No workspace path or file bytes enter the event log.
The web app shows image thumbnails and opens published file links through the
same conversation file route. The type worker accepts a well-formed SVG with an
`svg` root, but refuses document type declarations and entity declarations. The
worker sends SVG with an XML declaration through the same XML checks even when
file-type reports `application/xml`. The route serves it as `image/svg+xml` with
`nosniff`, `default-src 'none'; sandbox`,
and download or inline disposition. The browser uses an image element only.
This lets people see SVG without treating its markup as a page. The route's
sandbox still applies if someone opens the file address directly.

The server saves `agent.file_publication_started` before pulling any publication bytes.
Its digest binds the ordered artifact list to the conversation and turn. Exact retries
must match it, including after an interrupted upload or refusal. Upload and card ids use
the conversation, turn and artifact id, independent of name or content digest. Every listed
file counts towards the same 20 MiB allowance on each retry, including saved cards.
A new report with files for an ended turn is refused; the original report sequence remains
replayable. Completion is recorded only after all cards and refusals are saved, so bridge
reconnects cannot skip unfinished publication. The binding event has no reaction.

## Private service startup

[The current launcher](../../infra/dev-stack/private-services.ts) supplies
[Budget](../budget/src/main.ts), [Approver](../approver/src/main.ts), the
[relay startup](../agent-gateway/README.robot.md#startup-and-ownership) and the
[gateway launcher](../agent-gateway/src/main.ts) to [runPrivateServices](src/models-main.ts).
Start the launcher once with `npm run models -w apps/server`. Budget holds
the existing silo lease and supplies the locked connection and started writer.
The [shutdown sequence](../../libs/models/lifecycle/README.md) stops the catalogue watch,
relay, configuration writer, gateway and private listeners in order. Each step runs
even when an earlier close fails. The installation agent finishes its current write
before returning control to Budget.
Only then does the process close the event store and both database pools.

## Saved routine Stop recovery

Part of #106. `routineLifecycle` runs beside the existing budget actor in `models-main`.
It inspects allocated roots with a routine preparation digest when the event position
changes. It loads chat and routine history before invoking `applyRoutineStop` with
the first matching prohibition. Completed occurrences need no further cleanup.
A failed root is retried without preventing checks for other roots. Startup rebuilds
from saved evidence; a missing reply never authorises another delivery.

`applyRoutineStop` remains disabled by default and during replay. In live cleanup it
uses the actor's checked Stop command, then supplies the saved computer closure to
`finishRoutine`. That command still verifies every binding and native termination.
The budget leader is checked before cleanup and immediately before finish publication.
An unresolved native process keeps the occurrence occupied and its holds intact.
A native completion before Stop polling retains its checked termination marker on the
computer closure. Cleanup records one interrupted finish and frees the occupied slot.
Restart and repeated cleanup retain that finish and the original Stop source.
The bridge independently recovers saved open starts for exact-turn interruption and
cancels that turn's pending start acknowledgement before sending Stop.

No event/API field, dependency or authority stream was added by the Stop slice. Production routine
delivery and `executionAvailable` remain disabled. Owner Ask,
success completion, process-exit evidence and fresh-install qualification remain later.
See [the own-check contract](../../docs/process/p4-24-pr12i/README.robot.md).

The bridge watcher now installs an internal routine wake function on the server's
chat options. It resumes only the saved assistant computer and requires the same
generation on the authenticated bridge. The function is available to checked
preparation, but no deployed scheduler callback calls it. Automatic company calls
and the public execution switch remain disabled.

`src/routines/restrictions/routine-company-preflight.ts` runs after authenticated wake and before private thread
preparation or root allocation. It requires the frozen routine's `serverId`, owner,
connection, profile revisions, verified account id and scopes to match one explicit
company choice. It reuses `companySelectionFacts` for installation, opt-in, OAuth
configuration, account evidence and available tools. The trusted profile reader can
use `readCurrentCompanyProfile` to confirm the saved verified account and its exact
credential in custody. The checked delivery binding supplies this reader, but no
deployed scheduler installs the binding. It also reads the
saved tool name, revision, catalogue digest, destination digest, policy revision and
zero-cent price. The current published review must still allow that exact tool, with
the same installation and required scopes. Missing tool or price facts refuse.
The destination digest covers the remote server origin. It also reads the
saved MCP-server grants for the owner and assistant, checks their applied receipts
and current permissions, and watches the grant stream. An owner can use a team grant
only with current team membership. A returned local
binding names the same occurrence, root and computer generation. Its current-position
check runs inside the root allowance decision after private thread preparation, then
again during activation admission, immediately before sending, and during start
authorisation and acknowledgement. The company check also follows the other awaited
start and admission checks. Missing evidence refuses with a fixed
error. The check takes one global event position and checks every company stream
as it stood at that position. The allowance, activation and turn-start appends
sample the global position before their access callbacks and require it at publish.
A company change during a stream read therefore conflicts with the guarded append.
This can also refuse an unrelated concurrent event. The check reads the OAuth
configuration again after the stream checks. It returns the digest of the loaded
configuration. There is no credential release,
company send or public execution switch.
Before its internal socket send, the sender saves `routine.run_send_authorised` on
the routine stream. The append checks current routine state and company facts inside
the event store's conditional publish. It saves the OAuth configuration digest and
the authorised Kubernetes custody record version, then reads custody again
before releasing the turn. It saves `routine.run_send_release_authorised` through a second
conditional append. This checks the routine, company grants, tool rule and deadline
after the custody read. A missing or changed credential records a delivery Stop
with reason `credential_changed` and the sender does not release the turn. It cannot
call a company tool because company execution remains disabled. The authorisation
to send takes effect at the position of the second conditional append. A Stop,
grant revocation or tool Block saved before it conflicts with that append and no turn
frame is sent. Changes saved after it follow the authorised send in event-log order.
The bridge polls saved Stop requests and interrupts an already running turn.
There is no further company or routine read between that append and the socket send.
The first authorisation check still reads custody before saving its event. It also
reads the configuration again inside the conditional append. A changed digest,
conflict or uncertain result prevents a send. Neither record proves delivery.
Production company sending stays disabled.
Existing records without `serverId` remain readable but cannot pass this check.

`test/routines/company/routine-company-preflight.test.ts` covers the valid choice, changed or missing
tool facts, current Block and Ask modes, unknown current tariff, missing exact-tool
scopes, a stale preflight,
owner and assistant grant revocations, and changes to account, scopes, custody,
profile revision, owner choice, opt-in and publication. It also covers a policy
Block and a team grant revocation saved while a later position read is pending.
It also checks all 84 combinations of six streams or the OAuth configuration and
twelve read points, plus changes to each one between the company check and a
conditional append.
`test/routines/handoff/routine-handoff.test.ts` checks post-wake refusal before allowance and no
preflight during disabled or replayed work. These tests use synthetic account evidence.
`test/routines/composition/routine-composition.test.ts` supplies a synthetic preflight for its existing
delivery and recovery tests. It also refuses profile and opt-in changes during native
preparation without saving an allowance, and a policy change during activation
admission before turn delivery. It cannot prove live company custody.
The governed company send and fresh-install journey remain NOT RUN.

The private models library has a company audit check, but this server does not
register its synthetic profile reader or a company sender. No public route, routine
composition switch or browser path can invoke it. See the
[company call contract](../../docs/process/p4-24-pr11c/README.robot.md).

## Explicit requester account kind (P3-8 PR 4s; Part of #49)

The existing selection POST accepts optional `ownerKind: personal | company` on select.
Omission preserves the personal contract; clear remains unchanged. The session supplies
the requester. No company verification reader is wired into this route, so company
choices return unavailable. Successful receipts still contain only status, sequence and
changeRef. No browser UI, credential release or live company activation is added.

## Delegation history

Modern delegation outcomes in organisation history are read from the bounded audit
projection. The server checks the child conversation's current read right before
showing its task id, execution outcome, evidence or task link. Parent references
need that parent's current read right as well. A reader without the child right
gets one neutral entry with no identity, result, private count or link. Missing
joins report unavailable; money stays unavailable even after execution ends.
The list and detail routes load history before the current organisation access
check, and GET does not append or start work. The publication collision test
continues to protect parent conversation history from child references.

## Organisation overview read

`GET /api/org/overview` accepts optional `limit` (1–50, default 20) and `cursor`.
It requires a current Owner or Admin membership and matching organisation session.
It loads projection data first and checks access once before sending any rows.
The data deadline is two seconds; access validation has its own deadline.
Each source reports its projection checkpoint, read time and current, applying or
unavailable state. The response also returns role-based navigation capabilities. Publication, memory and routines are unavailable until their
owning summaries exist. An incomplete source never yields an all-clear response.

The read caps each existing source at 50 records plus one overflow record. Overflow
marks that source unavailable and leaves the other sources visible. It reads the
member directory, provider state, tool catalogue and current spending-effect index
without scanning streams or calling the unbounded effect list. Rows contain only
recorded identifiers, safe status, event time when recorded, revision and a link to
the owning read. The provider's secret reference and private work are omitted.

[Admin Overview](../../libs/admin/overview/README.robot.md) combines the results in memory.
`test/administration/org-overview.test.ts` checks ordering, cursor and partial states.
`test/budgets/spending/spending.test.ts` checks access, privacy, absence of GET side effects and
the same safe rows after an index rebuild against disposable services. A fresh-install journey is still NOT RUN.

## Saved requester writer lease (Part of #58)

`@opencrane/computers-control/request` checks the latest human request, saved membership,
participation, posting and desktop rights before the internal start, renew and Return
commands. History loads before the short write check. The
[writer lease](../../libs/computers/control/leases/src/writer-lease.ts) requires a
matching quiet receipt and current computer generation. Each command makes one
conditional append on the computer stream. A lost append reply is checked by reading
saved status; it never repeats input. Return closes a local writer slot before append.
The slot compares saved lease state before and after access checking, then checks
access again after the final computer read. Its 1,500 ms permission period starts
when that final check starts. The saved expiry sets a monotonic deadline that a wall
clock change cannot extend without a saved renewal. Retries with one command id
must keep both expiry fields unchanged. It admits one writer session per computer
in the server process and stops input on expiry, Return,
access failure or event-store failure. A new process has a different proxy instance id
and cannot reopen its predecessor's lease. RFB client input permits only standard key and
pointer messages alongside display setup; clipboard and extensions are refused.
The production HTTP switch and desktop writer relay remain disabled. Live keyboard,
hardening and fresh-install qualification are NOT RUN.

## OAuth change position for routine sends

`src/routines/restrictions/routine-company-preflight.ts` requires the latest `mcp.oauth_configuration_recorded`
record on the tool server stream to be `ready`. Its digest must match the current
loaded OAuth settings. The preflight keeps that stream's position in its company
check. `src/routines/delivery/routine-sender.ts` calls that check inside the conditional send-authorisation
append, which samples the global event position before the callback. A settings
change saved after the callback's last OAuth read therefore conflicts with the
append. An unfinished change refuses preflight. No production settings editor or
deployed scheduler caller is registered, so company sending remains disabled.

## Conversation tail pages

`GET /api/conversations/:id/messages?tail=50` returns the newest 50 posted turns
with all their visible reports in saved order. A long turn can contain more than
50 feed rows. `before` is the oldest returned position when an earlier visible row
exists, or `null` at the person's first visible row. `?before=<position>&limit=50`
returns the preceding page. Both replies include the feed's newest `position`,
projection generation, computer state and dispatcher state. Limits are 1 to 100.
The route loads participation and rows before checking current access once. It
returns prose only after that check. It never uses a conversation stream in the
two-second write check.

## Checked company delivery binding

`createRoutineCompanyDelivery` supplies the saved-profile reader and credential
custody to the existing checked due hand-off. It uses the existing routine sender,
budget owner and authenticated computer wake. Its `enabled` option defaults to
false, and replay cannot send. The tick worker has no caller for this binding.
The public `executionAvailable` fields remain false. The recording native peer
test enables this binding explicitly, sends the original turn once and checks the
saved authorisation and custody version. The sender repeats company and access
checks after authorisation, then reads credential custody and saves one final
conditional access check before the turn goes to the computer. Company result and
settlement work remain separate. The source was based on main at
`b077fddde5bccb8ed8d9e7d5471bdfaffac7759f`,
which contains the saved-profile reader and credential use-time check.
`test/routines/composition/routine-composition.test.ts` holds the custody recovery reply while it saves
Stop, grant revocation or Block. Each case requires no turn frame.

## Credential custody in routine send authorisation

An enabled direct sender requires `confirmCompany`, `configurationDigest`,
`custodyRecordVersion` and `confirmCredentialUse`. Missing confirmation refuses the
send before it reaches the socket; it cannot use the old direct send path.

The custody-backed profile reader includes the Kubernetes custody record version
in its captured evidence. The conditional append reads custody again after the stream
and OAuth checks and requires the same evidence. Deletion or a changed version at that
read refuses the send authorisation. The preflight test changes custody after `recover`
returns and checks that the append saves nothing. Another test changes custody after
the final read and before publication. The saved authorisation alone cannot permit use;
the sender's later read refuses the changed version.

The composition fixture holds its monotonic clock during the unrelated-thread and late
worker-loss injections and around saved-stage recovery sends. Scheduling delays cannot
spend the production access period before the intended race or retry. Assertions and
production deadlines remain unchanged.

## Saved routine delivery and ceiling changes

`src/routines/preparation/routine-activation.ts` reads spending history before its short access check.
It applies new events before admitting or releasing a run. An open reservation
or a change to a ceiling alone does not block delivery. The check uses reported
spending against the current organisation, paying group, assistant and run limits.
A stop for this run or turn still blocks it. So does an older stop recorded only
by scope when it applies to the run after its allowance was saved.

Recovering a saved admission only confirms the earlier decision. Before sending,
the worker checks the current budget again. The final conditional release commits
the send. `test/support/routines/delivery/routine-spending.ts` charges another turn and records a
refused follow-up so the sender and hand-off tests can exercise a real limit.
The uncertain-write fixture holds its test clock until the
send fault. The sender fixture also holds its test clock after a long wake and
during successful send setup, including native-session retention and late access
changes. It restores the clock before measuring running-turn interruption. The
concurrent-allocation fixture holds time while matching requests wait for the
actor's serial queue. A delayed-publication case checks that the payer change is
reached and normal time resumes. Slow host scheduling therefore cannot expire the
access period before the intended change is injected.

`test/routines/handoff/routine-handoff.test.ts` starts with a saved checked due while delivery is off.
It restarts NATS, enables the internal test delivery, then checks that one session,
input, root and native start use the same occurrence. It checks that missed and skipped
receipts never enter the callback. The final release cases change a ceiling, save Stop,
revoke a grant or end leadership before the append. They use a controlled leadership
check, retaining real events, projections, permissions, budgets and socket delivery.
Each must finish its injected change and receive refusal from the release append. A separate case holds the real
PostgreSQL leadership lock beyond one second and checks acquisition-phase refusal
before hand-off, with no due, release event or turn sent. Each release refusal leaves
the scan without completed progress. The existing held-start, uncertain transport and
fourteen-second wake cases remain in that suite. These are fixture checks, not a
fresh-install or paid company call qualification. Production delivery stays off.
The same suite checks a competing call's reservation, a settlement, an assistant
exhaustion record, matching payer and assistant ceilings, and an unrelated assistant
ceiling. A reservation saved after the callback's budget read must conflict with the
release append.

## Folders

[src/main.ts](src/main.ts) starts the server; [src/models-main.ts](src/models-main.ts) starts the models process.
[src/server.ts](src/server.ts) builds the server. Tests live in `test/`, with shared helpers in [test/support/](test/support/).

| Folder | What it does |
| --- | --- |
| [assistants](src/assistants/README.md) | Calls [Agents](../../libs/agents/README.md) to create shared assistants and lists the ones a person may use. |
| [audit](src/audit/README.md) | Returns permitted organisation and conversation change history. |
| [auth](src/auth/README.md) | Handles browser sign-in, sign-out and session status. |
| [chat](src/chat/README.md) | Saves conversations and carries assistant work, replies, stops and approvals. |
| [computers](src/computers/README.md) | Provides desktop views, screenshots and control-preparation status. |
| [effects](src/effects/README.md) | Reviews call costs and resolves supported uncertain outcomes. |
| [egress](../../libs/admin/permissions/src/egress/README.md) | Saves rules for connections to outside destinations. |
| [files](src/files/README.md) | Checks, scans, stores and delivers conversation files. |
| [integrations](src/integrations/README.md) | Registers and reviews tool servers, manages tool access and serves spending settings. |
| [members](src/members/README.md) | Manages invitations, membership, groups, roles and ownership. |
| [memory](src/memory/README.md) | Reads, saves, corrects and forgets permitted remembered facts. |
| [models](src/models/README.md) | Manages access to AI models for people, groups and assistants. |
| [onboarding](src/onboarding/README.md) | Saves the private survey, persona approval and scripted welcome progress. |
| [providers](src/providers/README.md) | Connects model providers and manages keys, checks and provider choices. |

## Fresh-stack CORE journey

Journey on a fresh dev stack: PASS

17 November 2026 (UTC). Tested head:
`5f9cfcfe2f571c875af8381d4a1a7bca4fd394a9`.
The final documentation commit records this receipt and completes the short limitations
list. Product source is unchanged from the tested head.

Claimed secondary stack 1 ran `infra/dev-stack/up.sh --fresh` under `nice -n 10`,
using managed calls with the stand-in provider. Playwright from the installed workspaces
used the slot's loopback origin at 1280 px and 390 px.

1. Sign in through Zitadel; refuse wrong organisation, expired sessions and hostile logout Origins.
2. Send a chat message, receive a streamed reply, reload, Stop another reply and reload again.
   Both widths keep the completed reply and stopped partial text.
3. Upload and preview files; refuse malware, unsupported types and oversized files.
   One deliberate lost-reply UI retry per width creates no duplicate file.
4. Refuse desktop viewing without access, grant it, then revoke it. Pixels clear in
   175 ms at 390 px and 396 ms at 1280 px.
5. Read permitted action/history records. Refuse other-member and owner access to private history.
6. Save group and assistant spending limits at both widths; refuse over-limit stand-in calls
   and keep the notice after reload.
7. Verify member and tool-catalogue replay, sign-out token boundaries and reauthentication.
8. Check service health with `infra/dev-stack/status.sh`, then release with
   `infra/dev-stack/down.sh` (exit 0). Final status reports `free`.

Local receipt: `docs/process/work-clean-1053-s1/journey.md`.
Local screenshots: `chat-1280.png`, `chat-390.png`, `history-refused-1280.png` and
`history-refused-390.png` in that folder. All four were visually checked for private content.
These files remain local to keep the explicit committed-file whitelist.

Own gates PASS under `nice -n 10`: `npm run lint:readmes`, `npm run lint:docs`,
`npm run lint:links`, `npx markdownlint-cli2`, `npm run typecheck`,
`npm run check:events`, `npx knip` and `npm run lint:changelog`.
The existing README checker first failed for the five expected violations after the
exemptions were removed, then passed repeatedly after the rewrites. The documented
unknown-event parser example also passed. No test or production code changed;
changed-test runs, changed-code ESLint and web build/tests were not applicable.
Independent review was not run.

## Reading after pilot restore

`PILOT_RESTORE_READ_ONLY=true` keeps normal authenticated reads and their access
checks. The server refuses non-GET and non-HEAD requests, apart from sign-out, with HTTP 503 and
`restore_read_only`, including owner claims. It starts no bridge watcher, child
recovery, live view or ownership seed. The restore chart omits the models container
and holds workers and scheduled backup. Authentication still uses the normal OIDC
routes and restored membership. The restore Job opens this mode only after checking
events, replayed tables, rights and files. Its NATS identity permits reads only.
Approval cards calculate cancellation or expiry without appending a terminal event.
`test/recovery/restored-read-only.test.ts` checks
read admission, held writes and owner-claim refusal.

## Add-on requests

`integrations/requests/addon-requests.ts` registers the member list and request POST,
admin queue and decision POST. It binds the caller to the session. For a write,
Server checks the member's current role before checking the decision path or
command. The [Tools commands](../../libs/tools/addons/src/addon-requests.ts)
also check direct calls. GET loads the
[request list](../../libs/projections/tools/addons/README.robot.md) and checks
current membership before returning rows. The
[API](../../docs/api/addon-requests.md) gives fields, limits and refusal reasons.

`test/support/tools/addon-requests.ts` shares the route fixture, session headers and
projection setup. The route tests cover a tool change after review is accepted
and before the conditional append, and require the request to stay undecided.
The [reply checks](../../libs/protocol/tools/addons/src/addon-requests.ts) reject private
failure details. Only the structured logger receives the cause of a failed save.
