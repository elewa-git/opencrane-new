# Model admission contracts

For people, read [README.md](README.md) first.
See the [Models contracts](../README.robot.md) for related topics and [test setup](../README.robot.md#run-and-test).

- Start with [gateway decisions](#conversation-records-for-gateway-decisions)
  and [refusal diagnostics](#private-gateway-refusal-diagnostics).
- For a web request, check [the connection](#egress-socket-checks)
  and [revocation](#relay-startup-and-revocation-checks-part-of-61).
- For access to saved facts, check [Memory references](#memory-reference-validity)
  and [preparation](#memory-preparation-request).
- For background work, check [routine removal](#routine-removal-evidence)
  or [side conversations](#saved-child-start-admission).

## Grant changes

After an Owner or Admin asks to see grants or candidates, Server checks access
and records the latest event position. [List progress](../access/src/access-projection.ts)
uses the smallest checkpoint across `members`, `groups` and `model-access`, or
zero if a checkpoint is missing. The list shows `applying` until every table
has reached the recorded position. Each grant compares its own position with
the same checkpoint. The grant source is `direct`, `group` or `assistant`.

[Admin](../../admin/permissions/src/models/access-routes.ts) handles both
model and tool grants. Its error checks use the same
[classes](../access/src/access-change-errors.ts) as the operations that save them.
A `TargetConflict` gives a reason for refusal. `ChangeUnknown` means the
server cannot confirm the outcome, so the administrator needs the original
command reference to check the result.

## Private listener routes

The [listener settings](contracts/src/decision-listener.types.ts) pair the installation's credentials
and history reader with the available services.
The [listener](../../../apps/approver/src/main.ts) binds to `127.0.0.1`. Pass a port to
`startDecision` or let the operating system choose one. Wait for the returned
URL before sending requests. Call `close` on shutdown to disconnect active
requests and wait for the server to stop.

[Gateway commands](../gateway/service-commands/src/gateway-commands.ts) handle the four signed operations on a
[separate listener](../../../apps/agent-gateway/README.robot.md#signed-service-commands).
[Approver](handler/src/decision-internal.ts) serves public keys and final provider permissions.
It returns `404` for the signed command paths.

The [handler](handler/src/decision.ts) can ask the local gateway to issue permits.
It cannot use them. For a new request, `verifyTurn`
checks credentials, loads history and verifies any recorded routine allocation.
It does not schedule work. `prepareCall` reads the body and any private context
before starting the final access check. A failed reply uses the same
[decision audit](../decision-audit/README.md) as the original request.

[The tool path check](turn-claims/src/decision-turn-token.ts) reads the two names in
`/authorize/mcp/{serverId}/{connectionId}` without decoding either one.
Run it before checking a personal account and again before issuing the permit.
The prefix still routes a malformed tool request through the refusal handler.

After checking access, Approver passes [the issuer](../../tools/mcp/sender/src/mcp-dispatch.ts) one
[`McpPermitRequest`](../../tools/mcp/dispatch/src/mcp-dispatch.types.ts) with the original request body,
policy, deadline and spending checks. A Memory call includes the prepared signer.
A personal call can carry a release reference. Only an allowed decision can set
the [private permit header](../../tools/dispatch/src/route.ts).

The [gateway receiver](../../../apps/agent-gateway/src/tool-listener.ts)
alone sends `/dispatch/mcp/` requests to the [tool dispatcher](../../tools/mcp/dispatch/src/mcp-dispatch-request.ts).
Startup and catalogue updates both require a plain loopback `dispatchUrl`
on a different port from `decisionUrl` before installing a tool route. A failed permit check
returns `403` with the refusal header. Only a refusal about previously loaded
Memory can also return its public reason.

Serve `GET /jwks.json` and final provider checks before checking the assistant’s
model or tool credentials. The launcher supplies exactly one handler for
`POST /budgets`. Use the [Budget operation](../../../apps/budget/src/commands.ts)
locally or the [private client](../../../apps/agent-gateway/src/commands/budget.ts)
in isolation tests. Both paths check the original writer session and
member permissions at the point of writing or confirming a receipt.
Approver returns 404 for `POST /computer-lost`
and `POST /settle`. The [Budget receiver](../../budgets/writer/src/settlement.ts)
passes the stream or permit ID and event ID to the [writer](../../budgets/actor/src/actor.ts),
which reads the saved evidence.
An unrecognised route still reaches the nightly and child checks, then the
model and tool routes.

## Private request bodies

[Request checks](../decision-request/README.robot.md) accept only buffers and reject a body
above 1,048,576 bytes before decoding UTF-8 and checking for duplicate JSON keys.
Return the original text so signed requests keep their key order and number
spelling. Only the empty string may skip the JSON check when the caller allows
an empty body. Personal responses use the same byte limit. Check the client
connection before placing a hold so that a disconnected caller cannot start work.

Use the [same value check](../decision-request/src/signed-value.validator.ts) for a provider command
and a budget change. Apply it only to the result of `JSON.parse`. It keeps arrays
and objects unchanged, including their key order. Verify the signature before
interpreting fields or dropping unexpected ones.

## Recorded turns

Models supplies the saved facts to [Authz](../../authz/turns/src/turn-binding-check.ts).
`requireRecordedActiveTurn` checks the first start and any close. `requireCurrentComputer`
checks the computer generation. The caller retains the original access deadline.

## Recorded web domains

[Isolation](../../isolation/network/egress/src/egress-domains.ts) reads the
saved list and position for the caller's silo. Models checks whether a pass
can be used for the requested destination, then rechecks before connecting.

## Decision dependency failures

The gateway authorisation endpoint returns HTTP 503 and the fixed message
`Decision service unavailable` for recognised NATS outages and timeouts,
`Current authority unavailable`, `Authority snapshot expired`, and unavailable
budget appends or writers. The response includes the request id but no
`x-opencrane-decision: refused`, reservation or tool permit header.
An audit failure returns HTTP 503 unless access or routine execution has already
been refused. Confirmed refusals keep HTTP 403 even if saving the deny audit fails.
No deadline is extended,
failed call is sent, or uncertain call is closed by this response change.

Membership and receipt checks preserve OpenFGA's unavailable status. A confirmed
missing receipt still stops the request, even when another receipt check fails first
or finishes in another batch. Inactive assistants are refused before receipt checks.
Confirmed membership or resource denials remain HTTP 403. Budget exhaustion remains HTTP 402. The same request can succeed
after recovery only by passing the normal access and spending checks again.

The ordinary MCP dispatch path prepares saved authority history and immutable
projection receipts before joining the shared budget writer queue. Personal-key
calls also prepare credential evidence there. Each preparation belongs to one
single-use permit. A personal call bounds queue waiting by the unused permit
lifetime, then starts the writer's two-second deadline after admission. A call
requiring no personal key retains its original access deadline through preparation,
queueing and sending; preparation never renews its permit.

The live checks keep prepared access-stream positions, current IAM permissions,
turn activity, memory, revocation, admin disable and conditional appends. Another
person's admission can advance the server stream without changing those rights.
The credential broker checks prepared positions again after private material reads.
A permission outage or changed grant still refuses the send. No receipt or authority
result is reused across requests. The dispatch tests retain real 400 ms receipt
work for personal and no-key calls. A separate test revokes a grant during the
budget queue wait.

`decision-refusal.test.ts` injects failures at event-store reads and budget writes,
and forwards real OpenFGA traffic through a local proxy that can return errors or
delay selected permission checks. It checks 503, absent permits, unchanged spending,
recovery to 200 and a saved member removal returning 403. Cold-history tests now
require 503 when their deliberately paused read expires; their access, money and
read-volume assertions remain in place. The authority suites are unchanged.

`decision-precedence.test.ts` keeps the permission outage active while testing
missing team-removal receipts, both response orders and a later receipt batch,
silo mismatch, inactive assistants and mixed permission denial/outage results.
It also checks that a member removal stays refused when saving the deny audit fails.
The budget retry test leaves an uncertain append unresolved, and the MCP test
requires no permit when the access dependency is unavailable.

The shared history/access request timeout returns exactly HTTP 503. The design in
`plan.md` requires an unreadable context to stop the call; it does not prescribe 403.
The engineering standard distinguishes unavailable dependencies from rejected input.
A timeout establishes no access denial, so it reports unavailable. Both model and MCP
timeout tests retain their no-reservation and no-send assertions. History still loads
before the short access check, and neither deadline nor watched stream changes.

The gateway's delayed-grant tests also require 503 when their 2,200 ms pause prevents
the grant read from completing before the original deadline. This includes a revocation
saved during that pause: the decision has not read it before timing out. A revocation
read within the deadline still requires 403. Both cases retain the exact send and
reservation counts. The server's IAM-outage integration case requires 503 at decision
admission; its later dispatch refusal and saved no-send evidence remain unchanged.

The managed provider-history timeout also requires 503. Its ten-second read limit
expires before access is checked, so it establishes no refusal. The test keeps the
exact time limits, zero reservations, zero reserved and spent cents, and no provider call.

## Shared private caller checks

`privateCallers` is the unchanged registry formerly in `apps/computer/src`.
The computer proxy and disabled server recall assembly use this one implementation.
The computer imports the `@opencrane/computers-private-callers` entry point. Its image
copies that file and the package metadata; it does not load the main entry point
or install the library's server dependencies. The registry uses only `node:crypto`.
Registration records the conversation, turn, computer generation, input generation
and expiry. `identify` finds a live caller; `permits` checks its turn and bound thread;
`check` also matches the conversation and both generations against the registration.
Close and expiry remove permission. Used turn identities cannot register again until
restart. The two-active-caller, 4,096-used-turn and 120-second limits are unchanged.
The registry is temporary process authority, not a replacement for saved turn events.
Only trusted internal code can register a caller. Native launch wiring remains pending.

The existing computer private-proxy tests exercise the shared implementation through
the proxy. Server personal-recall tests also use the real registry, with saved turn
fixtures, to check missing or mismatched grants, ordinary turns and caller closure
during assembly. No external dependency, event, API field or runtime setting is added.

## Conversation records for gateway decisions

The models process supplies `decisionConversationReader` to `startDecision`.
The reader uses the conversation projection's event index to load creation,
participation and closing records, the current turn's records and queued message,
and the latest message and turn start. It excludes the shared list of output reports.
The reader converts the remaining event-store clock budget to the PostgreSQL clock.
All lookup queries share that database deadline; event reads keep their original deadline.
It first proves that the index contains every global event position from one through
the lower of its checkpoint and the captured event position, without gaps. It also
compares the conversation's row count and latest position with an independent
coverage record saved in the same projection transaction. A missing row or missing
coverage record refuses the decision. It also checks every returned reference against
the saved NATS event. These records retain
requester, payer, turn, approval and shared-child checks without replaying earlier messages.
The reader then reads conversation activity after the projection's saved global
position, through the request's captured position, only when that range spans at most
64 global positions. A larger gap uses an already caught-up event-store summary.
Without one it refuses with `Conversation history is catching up` and starts a separate
background catch-up, bounded to ten seconds on the event store’s selected clock.
The refused request consumes no approval and dispatches no call. Later confirmations retain the same access deadline and read only activity after that captured position.
Sparse snapshots keep their checked position even when they omit output reports,
so approval confirmation cannot replay those reports inside the short write check.

The [decision summary](conversation/src/decision-summary.ts) keeps only the conversation id and
the recorded plan reference from each message. Keep a malformed saved reference
until the payer check can reject it. Dropping it could change who pays.
[The payer check](model-admission/src/saved-plan.logic.ts) compares the message and turn
references before checking the requester and validating the reference. An
[admission test](../../../tests/integration/models/chatgpt/test/decision-payer.test.ts) covers mismatched references,
a changed requester and a missing paying group.
[Activity checks](activity/src/activity-changes.logic.ts) compare turn ids without converting
them. Ending or invalidating Memory stops the current turn's decision. A pass
that excludes new loads also stops on other Memory changes for that turn.

Approval cards, held-call status and commands use this reader too. `readFirstEvent` shares the saved
creation position with participation and private-session checks. A lost or changed
creation still refuses the operation; no private content or access result is cached.
The bounded-reader test records both single-event and stream reads at 100, 1,500 and
5,000 earlier messages. Restoring the whole-history path must fail its read-count limit.

## Tool history and the shared request deadline

Ordinary MCP decisions keep the original two-second deadline from request start.
They read the indexed conversation records before taking the access snapshot, then
check only later activity and the small access streams. They do not restart the clock
after history. The gateway keeps its original two-second authorisation timeout.
Managed-model and Memory preparation keep their separate deadlines. Their gateway
transport allows fifteen seconds for the existing ten-second history preparation
and the later two-second access check. This transport wait does not extend access
or the lifetime of a signed Memory pass. Legacy model calls keep their earlier wait.

`tests/integration/models/admission/test/decision-fence.test.ts` keeps its refusal and money assertions unchanged.
It checks history plus access exceeding two seconds, and a late decision after the
gateway has timed out. The latter must record a refusal and leave no reservation or
uncertain hold. `apps/server/test/tools/integrations/integration-access-gateway.test.ts` also advances
the monotonic clock by 2,100 ms after history, or by 1,900 ms after history and
200 ms during access. Both must return 503 with no remote call. Its ordinary call
still requires 200, one remote call and the same request bytes. All cases require
the bounded history read to finish before access reads.

## Gateway configuration checks and call usage

Call [`localUsageReporter(actor)`](../../budgets/settlement/README.robot.md#local-usage-reports)
once inside the active writer lease. Pass
the result to both the poll and the final `ingestUsage` call. The reader
uses the silo and event store for tool and Gateway evidence. The
[usage contract](../../events/effects/README.robot.md#gateway-reports)
rejects caller-supplied prices and charges. The reader calls only
`reportUsage` for a checked provider report. A rejection stops the current
pass before advancing the offset. The [reconciliation tests](../../../tests/integration/models/usage/test/reconcile.test.ts)
check the failed line runs again before any later report.

Use the same byte offset when reading usage during shutdown. The ordinary poll
keeps an unfinished line until the gateway writes its newline. Once both pipes and
pending writes have closed, call `ingestUsage` with `final` set to true. Reject an
unfinished line, a shorter file, or a missing file if previous bytes were read.
A gateway with no reports need never create the file.
Gateway waits for pending file writes and reports an invalid record or a failed write
even if no health check runs between that failure and shutdown.

`gatewayUsage` ignores the exact `default/configuration` route for every HTTP status.
The route only confirms which configuration the running gateway serves. It sends no
model or tool request. Previously, its successful probes became random
`gateway.observation_recorded` events with `observation_missing`. Those writes could
change the global event position during a conditional budget append and stop the writer.
Ordinary model, tool and provider refusal observations keep their existing behaviour.
The `default/personal-model` route has no company reservation. Only its HTTP 401
authentication failures enter the gateway audit. Models records personal dispatches.
[Gateway startup](../../../apps/agent-gateway/test/gateway-start.test.ts)
checks 200, 401 and 403 control responses, alongside the
existing provider JWT refusal test.

## Private gateway refusal diagnostics

The [request handler](handler/src/decision.ts) and [tool dispatcher](../../tools/mcp/sender/src/mcp-dispatch.ts)
use the same [private reason codes](refusals/src/decision-refusal.ts).
The decision service logs `Gateway request refused` at warn level before recording a
caught refusal. Each line contains its generated `requestId`, route, check stage,
elapsed milliseconds and a fixed reason label. The request id joins the private log
to `decision.recorded`. Unverified turn ids are never copied from request headers.
Only explicitly listed exception messages and known error classes select a label.
Keep the original error and its cause for classification. A directly constructed
`ZodError` also means `invalid_request`. An object with only a matching
`message` cannot claim a known failure. The dispatcher rethrows the original
value after logging. [Failure tests](../../../tests/integration/models/refusals/test/decision-error.test.ts) check
the reply and log for the same request.
Unknown errors use `decision_unavailable`; raw errors, stacks, headers, credentials
and request bodies are never included. The public response and event contract stay
unchanged. Operators find these lines in the models process log, beside the gateway.

`tests/integration/models/refusals/test/decision-refusal.test.ts` resumes a computer, restarts the decision service and
calls the real gateway with current and stale credentials. It also checks malformed
credentials and an unavailable event read with a secret canary in its exception.
The authorised resumed call succeeds offline. The live rerun's 403 has not been
reproduced; its cause remains unresolved until a live run captures the diagnostic.

## Egress socket checks

The relay uses [`connectEgressDestination`](../../isolation/README.robot.md#egress-socket-checks)
from `@opencrane/isolation-network-egress/guard`. Isolation checks the TLS ClientHello and
all DNS answers before opening a socket. The relay forwards the buffered bytes and owns both sockets.
Remote MCP discovery uses the same [address checks](../../isolation/README.robot.md#address-checks).
The existing gateway assertions remain. Additional cases use these socket checks
behind real gateway/NATS fixtures and check exact bytes without outer credentials.

The [app listener](../../../apps/agent-gateway/src/relay-listener.ts)
binds a private port per permit. The [registry](../../isolation/network/relay/src/egress-relay.ts) checks access
before calling `open()` and owns both connected sockets. On a failed bind it
closes the listener, records `failed` once and refuses reuse of the permit.
Registration validates the destination and accepts expiry only within the next 60 seconds.
Each permit is accepted once per registry lifetime, including after expiry. Used permit
ids remain in memory until the registry is discarded; expired listeners and sockets do not.
A used or closed listener stays bound until expiry and refuses additional connections.
Closing by permit, exact normalised host/port or all cancels pending work and open tunnels.
The injected callback receives one close record even if it throws. It runs synchronously
and must not block. Counts are bytes written to each socket, including the initial hello;
they do not prove that the remote application received or processed those bytes.
`connectedAt` is the time the checked upstream connected, or null if it never did.
`address` is the checked IP passed to the connector, or null before that step.
Reasons are finished (socket ended), failed (transport error), refused (guard refusal),
expired, revoked (explicit closure) or unavailable (explicit outage closure). The first close determines the record.
The gateway fixture registers one relay after each allowed guarded CONNECT decision.
Production admission tests also run the startup receipt wiring. Routing-only tests
keep their relay checks without adding receipt file and event writes.
Own checks are in [the relay receipt](../../../docs/process/p3-20-pr2c-relays.md).

NOT BUILT: checked-set fallback. Startup wiring is described below.
Capabilities, admission rules and outage watchdogs are described below.
Durable closure receipts are described below.
Production startup enables CONNECT for supervised web requests. Fresh-install evidence
is recorded with the feature’s journey.
Own checks are recorded in [the receipt](../../../docs/process/p3-20-pr2b-guard.md).

## Durable relay closure receipts (P3-20 PR 2d; Part of #61)

`createEgressReceipt` is private to this package. Create it before registering a relay,
with its trusted silo, request, permit, channel and exact destination. Its stable id
hashes JSON `[silo, permitId, "tunnel-close"]`; the stream is `egress-<requestId>`. Pass `capture` to the existing close
callback. The callback copies validated fields into one pending record and starts
one asynchronous save; both sockets have already been destroyed. It rejects changed
records. The private caller owns the directory and one receipt object per relay.

The writer retains one JSONL file of at most 4 KiB with mode 0600. It syncs a temporary
file, links it without replacing existing evidence, then syncs the directory before
appending. Disk failures retain the record in memory. Store failures retain it on disk.
`retry` joins an in-flight save, otherwise attempts one append with a one-second
store deadline. Each read also has a one-second deadline. No retry timer is installed.
The saved event must match the original before status advances to saved. The evidence
file stays available for explicit restart recovery; this function scans no directory.
It returns pending on unavailable storage and never repeats network work.

`egress.observed` stores the callback fields and destination digest. Finished, expired,
revoked and unavailable closures have unknown outcome; failed and refused have error.
No closure proves successful processing. Invalid or foreign files are refused before
append. The event parser requires the silo-derived id, stream and system/models source.
This is application validation; separate process NATS credentials remain #432.

Tests use the pinned gateway, recording upstream, real NATS and PostgreSQL audit replay.
Native enablement remains a later part. Outage detection, admission,
capability binding, revocation checks and restart scanning are described below. The authorised original-receipt API
is deferred to keep this part below about 600 changed lines. The existing audit table
rebuilds receipt ids and outcomes; richer safe connection detail reads are still deferred.
Production CONNECT is enabled for supervised web requests. General command-worker
networking stays off. The personal Memory web journey is recorded below;
wider native qualification remains NOT RUN.

## Native egress route qualification

P3-20 #61 PR 2 is split at the gateway prerequisite to stay below 600 changed lines.
Production `models-main.ts` supplies `egressDecisionUrl` using its private
decision listener, enabling CONNECT and `/egress/capability`. The opt-in control URL accepts only HTTP
on `127.0.0.1` with an explicit port and no credentials, path, query or fragment.
Only the `computer-egress` JWT audience can reach this route. Model, MCP and provider
routes retain their separate audiences. Personal Memory-on turns use the same domain
list, current-access checks and saved egress Activity as ordinary personal turns.
The saved assistant kind must be personal. Shared, team Memory and routine turns
keep their existing refusals. Both [issuing the pass](egress/src/egress-capability.ts)
and [opening a connection](egress/src/egress-admission.ts) check the saved turn. Even
a malformed root reference excludes a turn from the personal Memory exception.
An unsuccessful admission can close only the saved dispatch with the same
silo, call and decision ids.

HTTP extAuthz copies the incoming method in agentgateway v1.5.0. The control call
overrides `:method` to POST and passes the CONNECT authority and verified bearer.
The dynamic backend reads only `extauthz.relay`. A route rule requires a numeric
loopback relay address. Missing metadata has no caller-host fallback. Request
headers are replaced before relay forwarding. No retries are configured.

`BudgetActor.admitDispatch` now accepts the non-metered `computer-egress` call kind
without a money hold. It uses the existing queue, saved stops, current-access
callback and single-use dispatch event. Paid model calls still require a matching
open hold. The fixture saves a decision first and consumes this gate before replying
to extAuthz. The production admission handler is described below.

`tests/integration/models/egress/test/egress-gateway.test.ts` uses real disposable NATS and the checksum-verified
gateway with a recording loopback relay. The control service is a test fixture.
It also verifies tokens strictly; the gateway JWT check alone permits clock skew.
The fixture is not a production capability issuer or policy reader. Its optional
relay registry tests the socket checks and closure described above.

Remaining PR 2 work: authorised receipt reads and open receipts. Durable close/outage receipts
are described above. The binary removes raw Host before extAuthz;
authority/Host disagreement still needs proof or the accepted broker fallback.
The first routing-only receipt did not cover DNS or TLS checks. Open-tunnel expiry
is now tested through the real gateway. The computer bridge uses this route for
supervised shell web requests. The [personal Memory web journey](../../../docs/process/work-brief-1221-s3/journey.md)
passed on one fresh package at both browser widths. Wider native qualification
remains NOT RUN.
The [receipt](../../../docs/process/p3-20-pr2-gateway.md) records this limited proof.

## Shared child model calls

The turn pass may carry `sharingClass: shared_only` only when the server saved that
class on the matching `computer.turn_started`. The pass keeps this separate from
`executionMode`. Model calls use the sender and the child assistant's recorded payer.
MCP and memory routes apply one refusal check after verifying the current turn and
before preparing personal credentials or Memory history. The check uses
`sessionConfiguration` derived from the checked signed class. It also refuses
preparation passes, as well as final Memory passes and MCP permits.
`decision-context.ts` checks the shared assistant payer using the configuration
from saved assistant and conversation facts. It also requires the saved start payer
to match. It reuses the bounded authority reader for assistant facts.
The gateway keeps its creator check and subchat exemption. Memory admission derives
the execution configuration from the saved mode and refuses missing or invalid modes.
A private turn cannot claim the class, and a shared child cannot omit it.

## Internal descendant admission

`admitDescendant` saves `computer.turn_started` and then a version 1
`delegation.started` for a signed internal decision. Each stage makes its own conditional
append to one stream. It returns `{ admission, start }`, both original stored events.
No route or production signer calls it. Native calls remain disabled. Admission requires
a matching saved root allowance and paying group; it cannot create or resize one.
The native bridge, thread grants and Stop work remain in later design rows.

The decision uses ES256, the configured issuer, audience `delegation-admission`,
`typ: descendant-admission`, the silo, and the full native start binding. It expires
within 120 seconds. Its `jti` and delegation id are the SHA-256 of the JSON array
`[silo, rootId, computerId, generation, spawnItemId, threadId]`.
No signature, another audience or a changed signed payload refuses admission.

Admission accepts private agent sessions with an explicit `memory_free` root, or
`shared_child` sessions with a `shared_only`, `restricted` root. Both require a saved
model/provider choice. Shared children copy `sharingClass` into both admission records
and keep `dataClass: shared`; private children keep `dataClass: private` at every level.
Shared admission checks the chat and assistant payer and current group membership.
It reads child and parent participation before the two-second authority check, then
reads only later changes. Inherited joins must still match the original parent joins
for the requester and chat creator. Rejoining the parent does not restore inherited
access; an explicit child join can grant a new period. No authority watch is added.
`tests/integration/models/delegation/test/shared-descendant-admission.test.ts` covers both levels, copied fields, narrowed
scopes, stale OpenFGA allows, closure, Stop, payer mismatch and two competing replicas.
Descendants keep the requester, payer, generation, conversation, model and provider.
Their model scopes narrow the recorded parent maximum; every other scope stays empty.
Current permissions and applied grant receipts are checked again, including inherited
revocations while OpenFGA still returns an earlier allow answer.

The computer stream enforces two descendant levels, four lifetime children per parent,
eight lifetime descendants per root and four active descendants. Closes free only
active slots. A conditional append serialises competing replicas. Conflicts reload
and repeat validation, within ten attempts and the original ten-second deadline.
Retries compare the whole binding and return the original event. Changed retries refuse.
After every successful append result, admission reads that exact stored position and
checks the event identity and full binding. Duplicate recovery cannot return a caller's
proposed event when another replica saved different scopes under the same id.

The start is copied from the saved computer admission, with that event's exact id and
position in `computerAdmission`. Its event and command id are
`delegation-start:<delegationId>`, on `delegation-<delegationId>` with expected position 0.
Retries read saved records before appending and work beyond the NATS duplicate window.
A competing append must match the original record. Missing or unavailable status never
allows an unchecked append or grants permission. Legacy starts and changed fields conflict.

`readDescendantAgreement(store, silo, assistantId, delegationId, deadline?)` reads the computer
history and the original delegation start within ten seconds. It returns the same pair
only if their full delegation binding and admission reference agree and the computer
admission is open and the delegation has no later record. The optional deadline replaces
the ten-second default. It performs no append or effect. Read errors contain no binding values.
The future minting caller must also check current root, access and spending rules.

History and grant summaries load before the two-second access check. That check watches
only the existing small authority streams. Later root activity is read incrementally.
`tests/integration/models/delegation/test/descendant-admission.test.ts` uses real NATS, PostgreSQL, OpenFGA and gateway
fixtures. The duplicate-window test uses the already installed Apache-2.0 NATS client
(`@nats-io/jetstream` 3.4.0), declared as a test dependency.
`tests/integration/models/delegation/test/delegation.test.ts` retains the refusal of native credentials and calls.
The tests cover lost replies at either append, retries after NATS duplicate expiry,
competing starts, changed bindings and references, missing/legacy/closed records,
unavailable reads and projection replay. These records grant no call authority and
create no budget event, hold, token or upstream call. Live native qualification: NOT RUN.

## Idle polling

`ingestUsage` accepts a `UsageCursor` as its third argument. The models process
keeps that cursor between 100 ms ticks. Its offset counts bytes after successfully
recorded complete lines. An unfinished line or failed event append is retried.
The gateway only appends to the file. If its size falls below the saved offset,
the reader starts at byte zero again. File rotation and rewrites are not supported.
Unchanged files need no content or event-store reads. A new process reads from the
start; saved event ids prevent duplicate records.

The budget actor remembers reservations with saved uncertainty. `expire()` skips
their repeated timeout checks. A restarted actor checks each old reservation once
and remembers the existing uncertainty. Later usage still records its observation.
`tests/integration/models/usage/test/idle.test.ts` admits calls before checking unknown timeout outcomes. It keeps
the call identity after expiry and restart, records uncertainty once, and retries
an effect write that fails after the budget expiry write succeeds. The final-check
cases in `tests/integration/models/admission/test/decision-fence.test.ts` inject turn closure during the single access
check after the audit. Their refusal, release and zero-send assertions are unchanged.
Lost-output reports grant no authority. The existing output-report allowlist
accepts `agent.output_lost` so it cannot refuse an in-flight call or a reader.
Private turn admission keeps its existing small access streams.

## Tool activity during access checks

`outputReportTypes` includes `agent.tool_call_started` and
`agent.tool_call_finished`. Neither changes access. The decision activity check
ignores them while still refusing turn closure, Stop and revoked access. The
regressions inject each type during both model and MCP decisions. Omitting
either type makes those decisions return 403. Approved Ask retries also accept
both types and use the approval once. The server's approvals GET regression
adds each type during its access check and expects 200. Removing the matching
entry from `outputReportTypes` makes that read return 503. Chat and computer
facts catch up before the short access check; only new activity is read during it.

Decision checks allow catalogue renewal only when the saved tool rules are unchanged
and the catalogue is still published and current. `confirmCatalogueRenewal` uses
`applyToolPolicy` through a bounded stream summary. The summary reads new events after
its saved position and checks catalogue digests through the existing projection rules.
Its policy revision must be no later than the decision's original position. A failed
check followed by a successful renewal still invalidates the older decision.
Initial personal Memory uses this same check during preparation, loading and delivery.
The original access deadlines, membership and grant checks remain in force.

## Conversation closing reads

`history` includes `conversation.closed` records from the participation stream
when reading conversation facts. It sorts both histories by their saved position.
`decisionActivity` includes both close formats in its existing conversation activity read.
It uses the event store's single indexed query and does not read another authority stream.
Its final check reads only new records and treats a close on either stream as a refusal.
The combined query returns no unrelated entity events or participant changes.
Human approval decisions also check newer records on both streams before saving.
They resume from the saved global event position without rereading messages.
Participant changes do not become message activity. Access checks still use their
own member, participant and grant facts. Older closing events remain valid.
The decision, gateway and approval tests write current closes to participation
streams. Projection replay tests also cover the earlier form.

## Decision activity summaries

Authz checks catalogue renewals. Models times the read and prepares Memory history.

Model decisions use Authz to read `decision-grants` through `readStreamSummary` before the
access check. Each model keeps separate maps for member, assistant and team ids.
A map entry keeps only the latest action, event id and sequence as a compact JSON
string. The event id is needed to check that OpenFGA has applied the change.
The action also records whether a team was ever granted access. The resource kind
and id come from the model stream, after each event is checked against that stream.
The cache does not keep the full event or extra fields that cannot affect the
decision. Revocations without `granteeKind` update all three identity kinds.
Previously granted teams remain known after revocation, so delayed OpenFGA updates
cannot keep their old
access usable.

The check reads changes after the global position captured before catch-up,
including changes saved before the access check opened. History and access share
the original two-second request budget. Compared with #198, PR 2b is stricter
in two cases:

- A relevant grant change saved during catch-up refuses the current call, even
  when the summary includes it and OpenFGA has already applied it.
- An older revoke without `granteeKind` refuses the current call if its id was
  ever granted as a team on this model. The team need not own the assistant or
  currently include the requester.

These rules never add permission. OpenFGA still decides whether the requester
and assistant can use the model. Unrelated typed member grants keep working.
The [model API](../../../docs/api/providers.md#model-calls-during-grant-changes)
describes these extra refusals for callers.

### Grant memory budget and queue

The grant cache keeps at most 64 model summaries. It has an estimated budget of
16 MiB across one store in one process. Each summary counts as 256 bytes, and each
kind and id counts as a 160-byte record for a UUID id and a compact record of at
most 51 UTF-8 bytes. Longer ids and records add two bytes for each byte above
those allowances. This also charges longer event ids and sequence numbers.
100,000 UUID grantees fit on one model: 16,000,256 estimated bytes. The count is
per kind and id; a legacy revoke can keep three records for the same id.

Whole grant summaries are dropped, starting with those used least recently. A
summary larger than the whole budget is dropped on its own. The next call reads
that model from sequence 1 to rebuild it. More than 64 active models, longer ids
or more than 16 MiB of cached facts can therefore cause repeated cold reads.
The estimate covers retained summaries; it does not cap active reads, caller
copies or complete service memory. No
permission check skips catch-up to avoid a rebuild.

Each model has its own queue. Calls for that model wait for earlier catch-ups,
including a catch-up whose caller has already timed out. Other models have
separate queues. Each live decision's event-store catch-up read has a ten-second
deadline starting when its queue slot runs. The caller still has only two seconds
and refuses when that time runs out. Background catch-up may then continue. A
later call resumes after the last applied event if the partial summary remains
cached. A cold model may need several attempts to finish. Several earlier calls
can make the total queue wait longer than ten seconds. Queued reads are not
cancelled when their callers time out.

A call is refused before issuing a permit if the saved history ends before the
summary's latest position. Processes must restart after an event-store restore.

`tests/integration/models/admission/test/decision-grants.test.ts` checks that 100,000 UUID grantees stay cached without
full event payloads. `tests/integration/models/decision-history/test/decision-cost.test.ts` checks 10,000 members on one
model and another eight models with 1,000 members each in one process. After
warm-up, two rounds of real HTTP decisions use only later grant reads and finish
within two seconds. It also covers 3,000 grantees, 15,000 edits to one grantee,
revocations before and after the summary read, delayed team receipts and restored
history. `tests/integration/models/admission/test/decision-fence.test.ts` keeps all #198 refusal and harmless cases,
including zero-cent release after an allow audit and disconnection.

`decisionActivity` uses the auth `computer` summary and the models `decision-chat`
summary. The computer facts include the latest lifecycle event and the requested
turn's first start and first close. Admission requires the same Ready position
returned by credentials, no close, a server-owned first start, and matching thread,
conversation, requester and task. A start from another source cannot grant access;
a close from any source refuses it.

The chat summary keeps events in their saved order, except `outputReportTypes`.
A posted message keeps only `{ conversationId }` in its data. No decision reads
its prose. Each call copies rows up to its captured log position. The
unchanged `confirm()` checks later activity, including approval invalidation.
The shared two-second budget, disconnect check before reservation, watched access
streams and all existing refusal rules remain in place.

The kind keeps at most 64 chats with a 72 MiB estimated memory budget. Each kept
row counts as 1,152 bytes, above the measured UUID row cost of about 1,009 bytes.
This allows 65,536 kept rows: two 10,000-turn chats with creation, message, start
and completion events fit together. Reply chunks do not count because this
summary does not keep them. The shared computer kind has a separate 48 MiB
estimate. Together these allowances use 120 MiB of the 256 MiB heap cap. Model grant
summaries add a separate 16 MiB estimate, leaving 120 MiB for other service work,
caller copies and active reads.
Whole summaries are
dropped in least-recently-used order; individual refusal facts are never removed.
A dropped summary rebuilds from sequence 1. A summary larger than its whole budget
is dropped on its own, leaving other chats warm. Later calls may time out rebuilding
that summary. These are estimates for retained caches, not limits on peak memory
during concurrent reads or complete service
memory. More active streams than the cache can hold can cause repeated rebuilds.
No permissions check skips a catch-up to avoid a rebuild.

After an event-store restore, the server and models processes must restart before
serving requests. Each decision also reads both subjects' latest positions after
copying summary facts, within the original shared two seconds. A position below
its summary's position refuses the call before opening a call. This catches a
restore only while the stream remains below its old position. New events can
pass that position again, so the guard cannot replace the restart. The restart
is part of the restore drill. `confirm()` and its watched subjects are unchanged.

`tests/integration/models/decision-history/test/decision-cost.test.ts` drives real HTTP model admission at 10, 100 and 500
older turns with 10 and 3,000 chat events. It counts credentials, activity, access,
reservation and audit reads together. The 500-turn count and long-chat count may
exceed their short equivalents by at most two rows. It also checks cold catch-up,
fresh suspension or closure, start source and all turn bindings without new holds.
The cold catch-up test pauses the first chat read until admission times out, then
waits for that read to finish before checking a new admission on later rows.
A separate real-gateway test delays a saved allow record beyond two seconds.
It checks the 503 refusal, no provider call, the earlier reservation still held,
and a zero-cent `not_dispatched` settlement for the refused call alone.
It also checks that restoring either subject below its summary refuses another
call without holding more money.
`tests/integration/models/decision-history/test/decision-activity.test.ts` checks warm reads, removed output/text, saved order
and the captured position. It also checks that an oversized decision summary is
dropped and retains old approval activity when rebuilt. Two 10,000-turn chats
with 600 replies of 300 chunks each stay on tail reads. Existing fence, authority,
gateway and shared-assistant
tests retain their original security checks.

### Decision chat memory measurement

The synthetic reader in `tests/integration/models/decision-history/test/summary-memory.ts` supplies a posted message, a turn
start and a turn completion for every turn. Each message carries a distinct
32,000-character prose placeholder. Source rows are not kept by the reader.
Ids are 36-character UUIDs. Events include request, conversation and turn
correlation ids, with strings copied as on decoding. Node 22.23.3 uses `--expose-gc`
and a 256 MiB heap cap. Collected heap with and without the store gives retained
cache bytes, excluding loaded packages. Heap is sampled every 100 rows and at the
end of the build, before the final repeat read. Shorter peaks can be missed.

| Shape | Retained cache bytes | Total heap bytes | Sampled peak heap bytes |
| --- | ---: | ---: | ---: |
| One chat, 10,000 turns, unbounded | 30,275,336 | 64,426,712 | 89,749,528 |
| Two chats, 10,000 turns each, budget enabled | 60,547,128 | 89,576,120 | 113,902,064 |
| 64 chats, 10,000 turns each, budget enabled | 60,546,592 | 89,011,352 | 191,209,456 |
| One oversized chat, 23,000 turns, budget enabled | 3,248 | 27,929,664 | 129,964,440 |

The two 10,000-turn chats stay warm. The 64-chat run keeps two chats; older ones
are dropped. The oversized chat keeps no summary and rebuilds next time; its peak
includes that full build before dropping it. These figures measure one kind at a
time, without simultaneous catch-ups or a live models service. The computer
measurements are in the auth README.robot.md. The server chat kind uses its own
32 MiB estimate and counts compact report positions separately.

A repeatable command from the repository root is:

```sh
nice -n 10 npm run measure:summaries:memory -w tests/integration/models/decision-history -- chat 2 10000 1
```

Arguments are kind, number of streams, turns per stream and turns per thread.
The last number matters only for computers. Add `unbounded` to disable the memory
budget in this measurement; it does not change a running service's settings.
Use `chat 1 23000 1` for the oversized rebuild.

`NODE_DEBUG=opencrane-summary` logs each rebuild from sequence 1. Larger active
working sets remain tracked in #256. The remaining
whole-log report and approval reads are tracked in #253, #254 and #255. These
sites are outside this change. Fresh-install qualification remains in #63.

## Member reads

A new owner counts only after `member.ownership_confirmed` matches the saved
appointment. `currentMembership` reads the person's own member stream and the
ownership stream. `currentOwnershipMembership` also reads other appointed members'
confirmations when a command needs the full owner list. The ops worker uses
`ownershipConfirmationHandler` to save the confirmation.

Invitation acceptance uses these membership checks to recheck the sender's authority.
The server owns the [bound invitation checks](../../../apps/server/README.robot.md#bound-invitation-checks).

`readActiveMember(..., requiredRole = 'member')` checks events, ownership and IAM once.
`'admin'` requires Owner/Admin; reads use no `authorityFence` or conversation activity.
`readActiveMember` and `groupMembership` accept an optional last argument that checks
whether OpenFGA has applied a saved event. `readActiveMember` passes the event type
as well as its ID, so the server can recognise a pending first-owner ownership event.
Memory reads use the check to avoid asking about
the same event twice in one request. The next request checks again. Other callers
ask OpenFGA directly; spending and write deadlines remain unchanged.

## Confirmed model and tool refusals

A model decision whose member or assistant model permission is denied carries
`reason: model_access_refused` in its HTTP 403 body. Membership, assistant and
conversation access must all have been confirmed before this reason is used.
Other denials keep their existing reasons. A confirmed denial still takes
priority over an unavailable permission check. The refusal holds no money and
sends nothing to the provider. The computer keeps the reason for the failed turn
so the chat can explain that model access was removed.

The decision service adds `x-opencrane-decision: refused` to its 402 and 403
answers, including the error path. MCP backend reply policies remove this header
from tool-server replies. They do not run for an authorisation refusal, which
never reaches a backend. The computer proxy forwards no caller-supplied marker.
`tests/integration/models/gateway/test/gateway.test.ts` checks both paths with the real agentgateway: a refused call
keeps the marker with no upstream call; an allowed call whose tool server forges
the marker loses it, while its status and body stay unchanged. A malformed tool
call checks the decision error path too. The marker proves refusal before sending;
a body or `x-request-id` alone does not.

## Allow-only turn tools

The computer proxy sends `x-opencrane-tool-mode: allow` from the turn's saved tool
mode, rather than accepting it from the caller. The gateway forwards the header to
the decision service. If the current policy is Ask, `mcpPolicy` returns a
`policy_block` denial before any approval card is created. Requests without the
header keep the existing Ask flow. Unknown and repeated mode values are refused.
The real gateway test covers Allow changing to Ask with no new tool request or
`tool.approval_requested` event. No paid model call is made.

Invitation acceptance reuses `authorityFence` and `currentMembership`.
Their store arguments accept the read methods they use, allowing the server's
join command to keep its small store contract. `history` and membership reads
need `readStream`; the access check also needs `head`. Their behaviour is unchanged.

## Historical computer losses and initial model grants

A saved `computer.lost` marks pending usage for review only while it remains the latest computer
lifecycle event. It applies only to reservations saved earlier in the event log.
A newer reservation or a later claim makes the old loss a no-op. SQL handler receipts
still record successful no-ops. Event positions, rather than clocks or reused
computer ids, establish which reservation came first.
Initial model grants check current membership for people and personal assistant
owners. Removed members get no grants from older creation events. Existing grants
and revocations remain unchanged. Tests are `actor.test.ts`, `loss-backfill.test.ts`
and `grants-backfill.test.ts`; settlement history remains covered by `reconcile.test.ts`.

[Provider bindings](../providers/changes/src/provider-bindings.ts) read history before the two-second authority check and make one category-conditional append with `historyChecked`. Moves require both creation receipts, manage permissions and reviewed revisions. The default reaction never replaces a recorded choice or pause. Ordinary-call activation remains unavailable.

`providerDependencies` receives the read database from the provider route.
It shares [the routine presence check](../../projections/routines/README.robot.md#routine-presence-for-member-and-provider-reviews)
with `providerRetirementPreview` and member inventory. Both Models callers import
`providerRoutinePresence` from `@opencrane/projections-routines/presence`. Provider replies expose
only the status and category position, even when duplicate outcomes leave a row's
position unchanged. The reader saves the requested provider's creation record
separately for its permission check. Failed or expired provider inventory and
dependency preparation still reach current member and
provider permission checks before a fixed unavailable error. Invalid saved provider
history follows the same order. Routine execution and destructive-operation blockers
are unchanged.
Tests: `apps/server/test/models/admission/provider-routine-presence.test.ts` and the existing provider suites.

The chat-default command takes the silo from the checked installation. It uses
position zero for the first choice and the saved position for a replacement.
A move checks permission on both connections and records the old connection's
revision. Both public actions for setting the silo default use the same status
as the provider list. They require a reachability pass and a passing model
answer. The chosen model must also be supported and enabled. Binding commands
find saved ids across actors on the same provider. A different actor or changed
choice returns a conflict. After append, `readEventAt` checks the stored event before
returning its receipt, including duplicate recovery. The automatic default calls the
private binding command with `system:seed-provider-default`; public command schemas
reject its colon. Only automatic selection follows the first verified provider.
An owner or admin can choose any ready connection with an enabled chat model.
For a `provider.models_selected` trigger, the handler requires that exact event in
its provider history before considering the automatic choice. A missing event
throws so the dispatcher retries. Verification before model selection can still
finish without a choice; a saved choice or pause remains final.

`apps/server/test/models/providers/provider-binding-guards.test.ts` covers concurrent same-id requests,
actor reuse, the reserved reaction id, explicit initial defaults, independent source
and target access checks, key references, registry support, access rechecks, history
ordering and changing reads, pause preservation, replay and status reads after role loss.
Its fixture initialises both provider and routine projections. Each history-fault test
requires a successful dependency read before withholding or changing saved history.
It uses disposable NATS and OpenFGA plus PostgreSQL with `PG_TEST_URL` set.

The shared provider append helper reads the event at the returned position before
returning a receipt. It checks the silo, subject, command id, actor, event type and
request data. A binding and a configuration request that reuse one command id
cannot both report success. The request for the other operation returns a conflict;
status GET reports the operation that was saved. A missing saved event refuses the
receipt as unavailable. This check also applies to verification records.

The binding guard tests cover both save orders with an append barrier, status
recovery, retry access expiry and revocation, failed appends and individual saved
event identity checks.

## Memory recall capabilities (P4-12 PR 3a)

Only `/mcp/memory/server` receives signed `x-memory-context` from the shared dispatcher.
Before issuing a pass, ext_authz checks
live turns, requester/assistant `mcp_server` grants, and Allow recall policy.
Recall also requires current `memory_read` grants for its selected scope.
Claims bind silo, requester, assistant, computer/generation, conversation, turn, thread,
operation, selected scope, private content class, call/decision ids, body digest and event position.
`dispatch` binds the pass SHA-256 digest, backend generation, schema digest and policy revision.
The backend compares the signed revision with current policy and the generation with its
configured instance. It consumes each pass digest once, before any asynchronous rights check.
Its bounded process-local cache retains consumed digests until expiry. Contexts issued before
that backend started are refused too. The dispatcher also consumes every pass before checking
it, including refused attempts. Neither process retries a consumed call.
The server verifies ES256, issuer, audience, expiry within two seconds and body/thread binding,
then rechecks live rights and policy. Only an explicitly recorded `restricted` turn is allowed.
Legacy starts without a mode, `memory_free` starts and shared-only contexts are refused.
Both `memory_read` and `mcp_server` need current recorded `grant.given` events for
the requester as `member` and the assistant as `assistant`, as well as OpenFGA permission.
For memory reads by a team assistant, a recorded `team` grant to its owner group can
also supply requester rights after current recorded membership and OpenFGA membership checks.
A revocation without a kind removes both matching identity kinds. Leftover OpenFGA
permissions and grants for another identity kind cannot replace these recorded grants.

### Notes and group recall (P4-12 PR 3b)

Choices come from the server-recorded assistant: the requester's person scope,
the bound assistant's notes, and a team assistant's owner-group scope. Another
group membership or another assistant owned by the requester cannot expand this list.
A personal assistant must belong to the requester. A team assistant requires current
recorded owner-group membership and OpenFGA permission, including for personal recall.
Inactive assistants and pending membership removals refuse before any fact query.
Only small assistant, member, team and grant streams supply these access checks.

Discovery and listing need the recorded MCP grants and current live audience, but
do not read facts or require a personal memory grant. Recall checks the selected
scope's operation grants separately at both gateway and backend admission.
Ordinary personal assistant threads receive the reviewed Recall, Remember, Correct
and Forget tools. Isolated native descendant callers remain disabled. Shared source
references do not grant access to personal writes.

The earlier recall-only work was built before the personal command path merged.
Personal remember now uses that path, as described below. Server-recorded shared-only
execution and shared agent writes remain separate work. A caller's `shared_only` claim
is still refused; shared execution input isolation is not established.

Review follow-ups now cover fractional-second expiry, independent discovery
version/name headers, and the issuer's two-second cap and shorter caller deadline.
Reversed lifetimes also fail through future issuance or expiry; that check is redundant.
The remaining snapshot-filtering and independent recorded-identity/closure guard
cases from verify1 remain follow-ups. The earlier qualification limits below still apply.

Source checks on 9 October 2026: PASS for `npm run lint` (including Knip),
`npm run typecheck`, `npm run check:events` (99 types) and `npm run lint:changelog`.
Both five-file targeted runs passed 164 tests with `PG_TEST_URL` set. An additional
MCP-only run passed 34 tests after revocation checks gained fresh signed passes.
Final checks of the changed TypeScript files and the models package also passed.
All lint, typecheck and Vitest commands used `nice -n 10`. Dependencies were installed
with `npm ci`; NATS and Lychee use the requested shared-tool symlinks.
The test commits precede implementation. The full root suite and live fresh-install
qualification are NOT RUN. PR #299 was still unmerged at this receipt, so this branch
uses its source and needs rebasing onto main after it lands.

### Review correction evidence

The regression tests were committed in `692b5c0e` before the fix in `4cadf010`.
The real-service run returned HTTP 200 for both an absent recorded memory grant
and a legacy mode-less turn, where HTTP 403 was required. Both now refuse before
any fact query. The successful fixture records `restricted` explicitly.

`tests/integration/models/memory/test/memory-context.test.ts` checks a well-formed wrong-key signature, issuer,
audience, algorithm, required and bounded claims, lifetimes, independent request
bindings, strict recall arguments and request limits. The [Memory tool suite](../../../apps/server/test/memory/mcp/README.md)
checks backend identities and starts, current permissions and revocations, missing
keys, concurrent access and activity changes, the original deadline, the complete
thread proxy → real gateway → backend call and model header removal.

The global `contextPosition` is recorded in the signed context. It is not a
content-context generation or a set of per-grant positions. Current recorded
access is checked again at both admission points. Network isolation of the backend
and fresh-install journeys remain NOT RUN. A matching signed context can be used
directly at the backend while it is still valid. This does not establish complete
section-3 qualification of the memory specification.

Final checks use `nice -n 10`. The targeted tests run twice with
`PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres`:

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/mcp/ \
  tests/integration/models/memory/test/memory-context.test.ts apps/server/test/memory/facts/ \
  apps/server/test/memory/changes/ apps/server/test/memory/maintenance/ \
  apps/server/test/conversations/turns/tools/turn-tools.test.ts libs/auth/tokens/test/tokens.test.ts
npx vitest run tests/integration/models/codex/test/codex-mcp.test.ts -t 'forwards captured Codex bytes' --maxWorkers=1
```

These runs cover 157 tests and one selected external MCP test per run. The full
root test suite and live fresh-install qualification are not part of this correction.

## Personal remember admission

The signed capability can name `remember`. Its scope stays the requester's person scope.
Group and assistant-notes writes return `agent_person_scope_only` even when grants and
shared recalled references are valid. Both requester and assistant need recorded `memory_write` grants and current OpenFGA rights;
a read grant cannot supply write permission. Ask and Block policies refuse the write.
Public discovery lists Recall alone. Personal chat offers can include the four reviewed
Memory tools. Each write still requires evidence for every loaded fact reference. Older
Recall-only installations keep working without a Remember policy.

`memoryRights` returns a final check that reads saved grants, current permissions and tool
policy again. It reuses the conversation history already read. The server calls it before
the conditional append, with the capability's original deadline.
For remember, repeated checks retain the original `decisionAuthorityFence`. They refuse
relevant access changes even when a removed grant has already been restored.
The returned `writeAuthority` gives the server this same check and its original deadline
for the store's `checkAccess` option. It watches the assistant, member, grant and relevant
team streams already selected by the rights check; no conversation stream is added.
Reads still
take a fresh access snapshot. Neither path adds conversation history to the access check.
It uses the dispatcher's `confirmDecisionAccess` loop. Access and later activity
checks repeat until both see no new events. A harmless admission cannot hide a
revocation saved while it is read. The original deadline still ends the check.
It watches small access streams and checks later turn activity separately. It does not add
conversation or memory-content streams to the access snapshot. The server's signed recalled
references and command checks are described in `apps/server/README.robot.md`.

## Shared child records

[`admitDescendant`](native-delegation/src/descendant-admission.ts) starts its ten-second deadline
before verifying the signature. `descendantAccess` checks the original
[budget allowance](../../budgets/stops/src/budget-turn.ts), asks
[People](../../people/main/README.robot.md#shared-chat-access-for-delegated-work)
to confirm shared participation and loads the model grants within that deadline.
Private work skips the shared check.

[Authz](../../authz/checks/src/authority-deadline.logic.ts) uses the earlier of the
caller's deadline and two seconds after the start of the authority check.
[`checkNativeCall`](native-delegation/src/native-call-check.ts) already has the original start
and [two-second deadline](handler/src/turn-verification.procedure-step.ts) for preparation. The native call
stays disabled after checking access.

Each confirmation checks activity, shared participation, the allowance and
authority in that order. Models repeats the checks until it sees no change.
[Conversations](../../conversations/main/README.robot.md#participation)
chooses the start of visible history separately from the join that grants access.

## Private turn memory preview

`memoryRights` returns a `confirm(deadline)` function for preview reads. It checks saved grants, current permissions and tool policy again using the conversation history already read. The final short check never reloads that history. Turn starts do not grant access or refuse a memory read.

## Memory reference validity

`memoryReferences(rows, silo, scopeId, custody, checkedAt?)` checks metadata and key status without
reading fact text. It keeps the first metadata for an equal revision, as the projection does.
It reads version-1 corrections as replacements, retaining all historical dependencies.
It refuses cycles and keeps legacy corrections or
tombstones unusable. Missing or damaged custody raises an error. Private turn previews omit
references that cannot be checked. Discovery offers recall only until trusted records cover
every loaded memory reference.
The event reader and the server's projected Recall reader use `checkMemoryReferences`.
Both supply the current identity, expiry and links retained from every revision.
A direct tombstone returns `erased`. A fact whose source has changed is invalid.
A supporting fact with quarantined text still needs a usable revision key.
Neither path opens supporting text. A saved permission decision cannot stand in for
a live key check.
The optional `checkedAt` is a timestamp in milliseconds for nightly selection at its
intended boundary. Other callers check the current time on each `current` call.
`current(reference, at?)` also accepts one timestamp for an individual check, including
all dependencies. Recall uses it to save the same time that it checked before appending.
Withdrawal can exclude expiry while checking saved evidence; it still rejects missing
revisions, replacements, tombstones and invalid dependencies.
Revision selection uses the same `shouldReplaceMemoryRevision` rule as the projection
and nightly scanner. The scanner supplies metadata-only custody because it opens no keys
and dispatch stays disabled; live readers still use real key status.

## Exact streams during model decisions

Model decisions read mode from the exact silo budget stream. They never read the
provider category. They load chat, computer and mode history before starting the
short access check, then read only new activity before reserving and returning a
permit. A provider-bound pass must match its recorded turn and still refuses on
the deployment-key route before issuing a permit. Switching on advances the budget
stream, so an old budget writer cannot append a reservation across that change.
If only switch-on records followed its last position, the actor moves past them
and retries a settlement or another budget change once. It refuses new holds,
including after replay, without stopping releases, expiry or later settlements.
Any change from another budget writer still stops the old actor. It reads only
events after its saved position when checking an append conflict.
Retrying a spending-limit change checks the caller's access again within its
original deadline. A refused change does not stop settlement of existing holds.
The actor compares the client's expected revision with `state.sequence`, the last
budget event shown in replies and the projection. Its private `sequence` includes
switch-on records and is used for conditional appends. Skipping a marker changes
only that writer position. An access-expired limit change or a refused reservation
therefore leaves the reported revision valid for the next spending-limit change.
A saved budget event advances both positions and makes an older client revision
conflict. `tests/integration/models/usage/test/actor.test.ts` checks retries with the projected revision, with and
without an open hold, and after switch-on refuses a reservation.
A decision audit uses a fresh command id and `historyChecked: true` against zero.
No earlier event can share that new command id.

## Pending computer control

`decisionActivity` includes a copied control summary. Initial model, tool and memory
admission refuses pending control. Its bounded activity check detects intent
arriving during authority checks, without reading the whole computer stream as an
access subject. `approvalActivity` shares the turn and control checks for approve
and retry. It does not read spending history or provider mode. Model and memory
admission keep their provider-mode checks through `decisionActivity`; this split
does not change their money checks. Explicit denial remains allowed. Tool and memory
sends also pass through the budget actor before tool-rule admission.
Memory discovery checks recall once and uses the same checked catalogue to decide
whether to list remember. `toolDecision` supplies the existing review, mode and zero-cost
rules for both. The backend repeats its own access check; write confirmations still
read current policy. The slow-read regression keeps the original two-second lifetime.

## Recall evidence during an access check

`decisionActivity` accepts prepared and loaded `agent.memory_context_recorded` events
as progress. Invalidated or ended evidence for the checked turn refuses its next
confirmation; another turn's evidence does not. The server records recall evidence
before replying through the existing one-use memory dispatch. No access streams are
added. Complete loaded-reference checks on every dispatch remain separate work.

## Loaded memory before dispatch (P4-15 PR 2d; Part of #97)

Use the same `LoadedMemoryRefused` error as
[Isolation](../../isolation/README.robot.md#unavailable-personal-context).
Import the class from `@opencrane/isolation-workloads-readiness/refusal`. Approver
recognises the error by its class and keeps the cause private.

`prepareLoadedMemory` uses the shared `memory-context-fold` on the turn's saved evidence.
It checks the saved identity and reads each loaded scope before the short access check.
The first confirm checks requester and assistant scope/grant access with the helpers
used by `memoryRights`. Later confirms retain that authority snapshot and its deadline,
checking saved grant changes without repeating IAM reads. Each confirm reads only scope
rows after its checked position, confirms access, then reads scope changes again.
If new rows arrived during access checking, it repeats both checks under the original
two-second deadline. It refuses with `memory_context_unavailable` if they cannot settle
before that deadline. After the final scope read it confirms access again, even when
no scope position changed. This catches revocations saved during that read without
adding scope or conversation streams to the authority fence or extending the deadline.
It then checks every revision and dependency at the current time.

Each stream has its own boundary for a released pass: its last exact position read.
Memory scope positions are read before the final small access check. A correction or
forget visible at that scope read refuses this renewal. If it is saved later, even
while the final access read is still running, this renewal may release a pass. The
next renewal or decision confirmation must refuse with `memory_context_unavailable`.
No extra reads chase later memory changes. The access check still uses only the
small access streams and keeps its original two-second deadline.
Bridge tests save both correction and forget during the final access read, allow
that renewal, then require the next repeated `agent.turn_started` to return the fixed
refusal with no token or context. Both changes visible at the last scope-position
read refuse the current renewal too.

`memoryReferences` has an explicit `event-only` mode for processes without revision keys.
Server reads and writes retain their custody checks. No scope or conversation stream is
added to the authority fence. A turn with no loaded references reads no scope stream.

The confirm also runs inside budget dispatch admission and MCP send admission. Saved
memory additions invalidate older pending passes. Refusals use `memory_context_unavailable`
without memory details. This check writes no context evidence and stops no process.
Cold replay reconstructs references only; it cannot recover a pending dispatch pass.
`test/memory/dispatch/confirmation.test.ts` in apps/server uses recording model/tool endpoints and a
real memory backend. Barriers cover forgetting during the member read and just after
access returns, at model admission, tool budget admission and the later MCP send check.
They assert no upstream send, no held money and no new send admission. The later MCP
check runs after its separate budget permission already exists. Tests also cover a
backwards scope position, incomplete history, expiry advancing during confirmation,
and repeated unrelated changes reaching the original deadline.
The older isolated-thread helper keeps its deployment checks. Personal chats use the
ordinary member-owned thread and the existing loaded-fact checks.

The server also uses `prepareLoadedMemory` at turn-pass renewal, before signing and
before returning the token. Both confirmations retain one authority snapshot and
reject new loaded evidence during signing. A caller without an IAM binding can check
a turn without references; loaded references always require the binding.

Remaining row 2 work: correction target proofs and agent correct/forget contracts.
Output release and process interruption remain row 3. Initial injection and native
forwarding remain later rows. Fresh-install qualification and real model calls: NOT RUN.

## Private egress admission (Part of #61)

`startDecision` accepts an optional `EgressRelayRegistry` for `/authorize/egress`.
The handler lives in `libs/models/decisions/egress/src/egress-admission.ts`. The `/egress/capability` route
checks both computer and turn passes before signing one destination and a web-fetch
operation digest. Pass issuance does not authorise a send; CONNECT performs admission.
`readEgressDomains` reads only the latest event on `egress-policy-<silo>`.
An absent or empty list allows every public domain. A non-empty list permits exact
normalised domain names only, on any HTTPS port. Old person and assistant destination
grants no longer decide admission. The saved list position is signed with the pass;
a changed list invalidates that pass. `domain_not_allowed` and `domain_setting_changed`
are explicit refusals. A redirect needs another capability and CONNECT decision. It reads turn facts within ten seconds,
then checks membership, assistant activity, IAM receipts and the organisation’s
domain-setting stream within two seconds. Team-owned assistants also check their
small team stream. Conversation and computer activity use summaries and later rows,
never whole histories inside the short check. The domain-setting position must match the pass.
Command passes for active Memory-free chat turns and personal Memory-on chat turns
are admitted. Both pass issuance and CONNECT check the saved turn settings and
assistant kind. The personal Memory exception requires no sharing class or shared
spending root. Other Memory-on turns and desktop passes stay refused.
One conditional `decision.recorded` precedes the serialised zero-cost dispatch check
and relay registration. The saved decision and dispatch prevent pass reuse after
restart. Audit uncertainty refuses connection. Replay registers no listener.

After the dispatch append succeeds, the handler checks current authority once more,
using what remains of the original two seconds. This checks the small member and
assistant streams, any relevant team stream, the organisation domain-setting
stream, new turn activity and the turn, grant and optional lease expiry. It never
rereads a whole conversation. A changed authority, expired pass or missed deadline
returns the fixed `egress_refused` response without registering a relay. The existing
`egress.observed` error outcome closes the saved zero-cost dispatch. It has no relay
fields because no listener was registered. A failed outcome save still refuses access.
After registration, periodic checks use the same admission rules. The relay also
keeps its original expiry; it never renews a permit.

The budget actor also repeats the access callback before each publish attempt.
If destination access, turn activity, the original deadline or expiry changes during
a failed publish, admission refuses before a second publish. The tests fail the
first publish without saving it, so those refusals have no saved dispatch or dispatch
error outcome. A transient failure with valid access still retries and saves one
dispatch. Tests cover changes both before that retry and after it succeeds, keeping
the later registration and error-outcome checks.

Tests use real NATS, PostgreSQL, OpenFGA and the pinned gateway with a recording
upstream. The initial failing test is in commit `98ba6b80`.
Authorised receipt reads, crash recovery and wider native qualification remain deferred.
The personal Memory web journey passed on a fresh package, as linked above.
CONNECT is enabled for supervised web requests; general command-worker networking stays off.

## Relay startup and revocation checks (Part of #61)

`startEgress` creates `MODEL_STATE_DIR/egress` with mode 0700 and refuses an existing
non-directory or wider permissions with `egress_directory_refused`. Each retained
close record is checked against its silo-derived filename and existing receipt checks,
then retried once and kept for normal running retries when pending. Invalid files stay in place and produce only `egress_receipt_refused`.
Registration prepares one receipt before listening. Refused confirmation removes that
prepared receipt and reports the refusal, so no empty receipt remains for retries.
Closing captures the record through that receipt. `interrupt` stops further registration
and closes active relays as unavailable. `close` also stops the retry timer and waits
up to two seconds for receipt saves. Calling both records each closure once. Restart
checks retained receipts without registering a relay.

The [relay types](../../isolation/network/relay/src/egress-relay.types.ts) take the close record and its six possible
reasons from the [event contract](../../events/egress/src/egress-observation.ts).
The receipt writer still checks the address, byte counts and times before saving.

Each relay checks every 500 ms, with no overlapping check. It retains its admitted
claims and the histories and positions of the exact member, assistant and team streams.
The organisation domain setting is read from its latest event, without replaying its history. Later checks read their heads and new events only. They reuse
admission checks under a fresh two-second authority fence. Turn and generation changes
use the original `approvalActivity.confirm` tails; conversation history is never reloaded.
Saved spending stops use `requireBudget` on the actor state, without a reservation.
A confirmed change to the current turn revokes the connection. If the check cannot
finish, close the connection as unavailable. Keep the original error as the cause
inside the listener. Save only the reason in the close record.
Harmless settings changes and unrelated assistants' stops leave the relay open.
Team membership receipts are required only for the requester. Another member's pending
addition or removal leaves the relay open. Team-wide events still require their receipts.
All egress receipt checks use `auth.checkApplied` to retain the OpenFGA status.
An unavailable result closes the relay as unavailable; an answered missing receipt
closes it as revoked. Other callers retain the boolean `auth.applied` contract.

An independent monotonic watchdog closes an affected relay as unavailable when proof
reaches 1,900 ms old, leaving 100 ms for socket teardown within two seconds,
including while a recheck is stuck. Initial proof starts before admission reads access;
receipt preparation and delayed dispatch replies consume that same lifetime. Successful
checks date refreshed proof from the start of their reads. They never extend permit expiry or reopen a closed
relay. Typed recheck failures distinguish proved revocations and spending stops from
store, IAM and current budget-writer failures. `BudgetActor.requireCurrent` checks the
budget stream position outside the money queue, without writing or replaying history.
It waits for unfinished commands first and repeats a read if a command overlaps it.
Slow proof reads cannot hold up reservations, settlements or stops.
A replacement writer or an actor awaiting recovery invalidates proof. Process leader-lock loss also
uses the existing shutdown path.

Startup retries pending receipts every second. Each receipt joins its existing save;
store reads and append retain their one-second deadlines. Routine batches do not overlap.
Shutdown joins every current receipt's save, including those added during an earlier batch.
Exact saved-event checks handle a lost append reply without a duplicate event or socket.
Shutdown stops retries, closes listeners and sockets, clears relay timers, and waits up
to two seconds for saves and active rechecks, including after an earlier shutdown signal.
A hung dependency may finish later; it cannot reopen a relay.

Admission fixtures stop both event delivery and the job workers before testing shutdown.
Stopping event delivery alone leaves pg-boss polling and PostgreSQL idle timers running.
Those callbacks can create timers during the fake-clock shutdown check. The check still
requires zero timers. A separate startup test counts all four owned timers before closing:
receipt retries, access checks, the proof watchdog and permit expiry. It requires zero
after shutdown and again after a waiting access check finishes.

Scope cutoff for PR 2g: crash markers, crash reconciliation and authorised receipt reads
remain for the next part. No crash proves zero bytes. `models-main.ts` supplies its private decision URL and enables supervised web requests.

Own checks use real NATS, PostgreSQL, OpenFGA and the pinned gateway. Tests cover organisation domain-list changes, member removal, assistant inactivity, ended turns,
conversation closure, changed generation, spending stops, harmless updates, narrow reads,
private directories, retained-file refusal, restart deduplication and permit reuse.
Fresh-install qualification: NOT RUN. Outage tests use recording sockets, fake clocks,
barriers and disposable NATS, PostgreSQL, OpenFGA and gateway fixtures. The SDK-outage
regression uses the existing Apache-2.0 `@openfga/sdk` 0.9.8 as a declared test dependency;
no runtime dependency was added for it.

## Agent correction and forget decisions (Part of #97)

Strict `correct` and `forget` inputs use the existing signed memory route and original
expiry. Correct uses the HTTP replacement fields plus scopeId, memoryId, dependsOn
and recallProof. Forget uses scopeId, memoryId, commandId, expectedRevision and recallProof.
Both require the requester's person scope, saved requester/assistant read AND write
grants, both current OpenFGA permissions and the selected tool's reviewed zero-cost Allow.
Ask returns HTTP 403 with exactly `{status: 'refused', reason: 'memory_tool_configuration'}`
through the gateway and backend, without an approval. Block and missing tools deny.
The fixed refusal allowlist also contains `agent_person_scope_only` and
`memory_tool_unavailable`. Configuration refusals keep the request id in the gateway
response header. Native admission is unchanged.

## Memory preparation request

[Gateway](../../../apps/agent-gateway/src/tool-listener.ts) selects the
built-in Memory route and provides its generation. Approver signs the original
request for that generation. Gateway sends the [preparation](../../tools/dispatch/src/memory.ts)
before the short access check. The separate `preparing: true` credential lasts
two seconds for Recall, Correct and Forget, and ten seconds for personal Remember.
Only initial authentication uses that lifetime. Loading has a ten-second limit. The returned random `preparationId` and `inputGeneration` become signed claims
on the later control. The [preparation claims](memory/src/memory-prepare-request.types.ts) carry the selected
operation and its binding to the original request. Check the status before reading
the reply, then require exactly a preparation id and input generation before
loading permissions. The preparation credential is refused on the execution route.
The memory route allows 15 seconds for the HTTP authorisation response so preparation
can finish. This transport timeout does not extend the signed pass or access deadline.

`prepareMemoryReads` loads turn facts and IAM receipts without retaining a permission
result. `memoryRights` uses those receipts only for already loaded events and checks
current OpenFGA permissions and saved grants again. At the saved position, a
revocation without a kind withdraws every matching identity. An unreadable kind
cannot stand in for a missing one. Only a team owner or a team grant adds its
team's receipts. Keep the [earlier identifier conversion](../../events/grants/src/legacy-identifier.ts)
only for those team references. A new access event with no prepared
receipt refuses the call. Correct and Forget also prepare write-grant receipts.
Their final access checks retain the original two-second deadline and grant positions.
Writes also repeat the current IAM permission queries during final validation; only
reads use the shorter confirmation of saved positions.
Remember and discovery continue to use their existing paths.

### Loaded memory receipt preparation

`prepareLoadedMemory` prepares IAM receipts for every scope already loaded by the turn,
including scopes absent from the next tool request. It shares the receipt reader with
`prepareMemoryReads`. `loadedMemoryRights` reuses those receipt facts for the selected
scope, group membership and current authority checks. It still reads current saved grants
and checks current OpenFGA permissions. New events without prepared receipts refuse.
Preparation runs before the original two-second access check. It does not add conversation
streams to the watched access streams. The same preparation also serves turn renewal.

## Memory withdrawal after completion (P4-15 PR 3g)

`foldMemoryContext` accepts a later invalidation with reason `content_changed`, `expired` or
`access_changed` for an ended context. It retains the ended status, references and accounting. This records evidence
for pending private reply removal only. Later loads remain refused; replay creates no
execution permission. The server invalidation writer verifies the saved cause and permits
one invalidation per context. Other terminal transitions retain their existing refusals.

## Permission to use a scheduled turn

[Authz](../../authz/turns/src/turn-origin.ts) verifies the trusted
conversation creation marker and the exact claim and frozen run.
[Turn allocation](turn-claims/src/turn-allocation.ts) matches that admission to the allocated
budget root and recorded computer turn. Approver has no scheduler or delivery
operation. Both checks read existing records. Routine history has a separate ten-second
limit before access starts. `authorityFence` watches no routine or conversation
stream. Later routine checks read only new events and compare exact
positions separately before model admission and final MCP send, including free calls.
Saved Stop, Pause or Retire refuses without `applyRoutineStop`. Missing or mismatched
evidence refuses too. Event-store outages and expired routine read limits return 503
without a refusal header or permit. Ordinary chats keep their existing deadlines.
`TurnOriginRefused` preserves HTTP 403, the `x-opencrane-decision: refused`
header and fixed `Routine dispatch refused` message if a later deny-audit append fails
or an earlier audit was already attempted. Other audit failures keep their existing handling.
Model retry handling retains this refusal too, without repeating an uncertain send.
Repeated older completions use `foldRoutineHistory`; they cannot replace the active run.
The guard saves nothing and grants no replay effect. Settlement and uncertain holds
retain their existing rules. The event and public API fields are unchanged.
Company calls, Ask enablement, scheduling and automatic execution remain disabled.

Tests extend the real internal routine admissions in `routine-session.test.ts`, then
use the model decision endpoint and a recording MCP server. They check delayed cleanup,
prohibition during admission and before send, altered evidence and consumed permits.
They also fail the deny audit after a saved owner Stop for both model and free-tool
requests, require 503 for stalled history and failed preparation or confirmation reads,
and keep unrelated routine,
conversation and computer-thread activity arriving throughout dispatch.
Full root suite and fresh-install/live qualification: NOT RUN.

## Routine removal evidence

`readRoutineRemoval` checks an exact saved member.removed against the occupied run,
its original member admission, owner, revisions and occurrence/activation ordering.
`readRootStopEvidence` also accepts a system access pause with that verified cause.
The cause must precede the pause. Both readers reject changed or foreign evidence;
neither requires the removed member's current IAM or spending rights.
Final decision checks read the routine prohibition before checking access changes,
so the same removal cannot replace that refusal with an ambiguous model retry error.
Budget cleanup and the bridge share this check. The bridge retains its existing
two-second observation limit, including slow evidence reads and completed pending output.

## Routine approval termination evidence

`readRoutineApproval` validates saved evidence only. The original request must precede
its first terminal event and follow the trusted preparation and allocation. Owner rejection
must name the frozen owner; an expiry record must be at or after the saved expiresAt. The
request can be stamped just after the hold starts; at most 15 minutes may remain.
Clock passage alone proves nothing. A saved expiry can follow an unused approval or a
used approval with matching saved proof that nothing was sent. Each use must follow
approval or the owner's saved retry request. Each retry and expiry after use must follow
`connection_refused` or `adapter_dispatch_refused` proof with `not_dispatched`, bound to
that permit, approval, conversation, turn, server and tool. Later proof cannot justify
an earlier expiry. Verification grants no retry authority. Requested, approved or used
records alone, foreign people, requests, turns, routines and silos refuse.
The routine-session tests cover saved expiry after use, owner retry and another unsent
use, including a NATS restart before verification and cold replay of the saved Stop.
`readRootStopEvidence` repeats these checks before budget or bridge cleanup. No approval
read mutates state, opens review prose, reads credentials, wakes or sends work.
Existing routine dispatch checks refuse the saved Stop before cleanup, including free calls.

## Typed memory access refusals (P4-15 PR 3i)

`currentAuthority` reports a confirmed permission denial or a saved inactive assistant
as `AuthorityRefused`. A confirmed denial takes priority over an unavailable permission
result. An unavailable-only result or unapplied relevant receipt remains an ordinary failure.
`loadedMemoryRights` checks
receipts and current permissions before treating missing recorded grants as a denial.
The server shares this check and `prepareMemoryReceipts` for personal withdrawal.
History and receipt preparation finish before the two-second access deadline.
No conversation stream enters that access check. Replay retains ended status and
loaded references after an `access_changed` withdrawal, without granting execution.

`readRoutineApproval` validates saved evidence only. The original request must precede
its first terminal event and follow the trusted preparation and allocation. Owner rejection
must name the frozen owner; an expiry record must be at or after the saved expiresAt. The
request can be stamped just after the hold starts; at most 15 minutes may remain.
Clock passage alone proves nothing. A saved expiry can follow approval if the card was
never used. Requested, approved or used records alone, foreign people, requests, turns,
routines and silos refuse.
`readRootStopEvidence` repeats these checks before budget or bridge cleanup. No approval
read mutates state, opens review prose, reads credentials, wakes or sends work.
Existing routine dispatch checks refuse the saved Stop before cleanup, including free calls.

## Assistant deactivation as routine Stop evidence

`readRoutineDeactivation` validates the occupied run's exact saved assistant settings event.
The event must belong to the same silo and assistant, set `active: false`, and follow due
and admission. Changed definition, schedule or control revisions refuse. The shared
`readRootStopEvidence` accepts this cause only for an access pause with reason
`assistant_inactive`, saved after the cause and naming the occupied occurrence.
Later reactivation cannot erase that evidence. Cleanup still matches the frozen owner,
assistant, payer, conversation and turn to the allocated root. Uncertain holds and full
late settlement remain unchanged. The focused server evidence tests exercise this reader
through `applyRoutineStop`, including disabled and replay calls without writes or dispatch.

## Initial memory permission decisions

The internal initial-load workflow can pass command-owned `AuthorityPermissions` through
`memoryRights` and `prepareLoadedMemory`. It checks each permission once and confirms the
original small access-stream positions after waits. The server establishes saved membership
first. Existing callers retain their original live permission checks. Full conversation
history still loads before the two-second access check.

Read-only initial Memory confirmations reuse that command's checked permissions. They
check the original access positions and current turn activity within the caller's
unchanged deadline. This avoids preparing the same grants again after a Memory record
is saved. Memory writes retain their full permission checks.

`memoryRights` and `loadedMemoryRights` reuse `authorityHistoryReader` across the
MCP and memory `currentAuthority` calls, scope selection and recorded-grant checks
in one snapshot. The reader retains only rows
at the original position and keeps the original deadline. Every authority call still
checks receipts, live permissions, turn activity and changed access positions.
Memory access and scope history use the [shared readers](../../memory/main/README.robot.md#shared-readers).
Their saved events belong to one store and silo. Each access check copies only
events at its original position. This saves repeated broker reads
without retaining permission results.
The cache holds at most 64 streams and has a 72 MiB size budget.
A cold catalogue catch-up happens before the short access check; that check reads
policy again and still validates expiry and later changes. The ten-second operation
limit and all shorter caller limits remain in force. Remember reuses its reader
through its confirmations because they keep the same original access check. Correct
and Forget keep their separate history reads at each confirmation. Live
permission checks, watched positions and the original deadline still run each time.
This avoids repeating grant history reads while a signed write is waiting to save.
Remember also reuses its checked tool policy during that original access check.
Every confirmation still checks catalogue expiry and later saved policy changes.
The cache belongs to one `memoryRights` call; another command reads policy again.
Remember uses the shared ten-second preparation and five-second write limits from
`@opencrane/events-memory-catalogue`. Its gateway, signed pass, backend and final checks
keep the earlier deadline. Other writes retain their two-second limit.

## Unconfirmed routine delivery Stop

`readRootStopEvidence` accepts source `delivery` only when reason is
`start_unconfirmed`, affectedRun matches the occupied occurrence, and cause identifies
an earlier `routine.run_activation_admitted` on the same silo and routine stream.
The saved sender attempt must match the current activation. The existing fold checks
all run identifiers and revisions. Budget and bridge cleanup share this reader.
No current lease or owner permission is needed to remove the cancelled attempt's
permission to run. No allowance or uncertain call is closed by this check.

## Nightly preparation

Approver returns 404 for this path. The
[Agent Gateway listener](../../../apps/agent-gateway/src/maintenance-listener.ts) accepts only `scopeId` and `nightId`
on `POST /maintenance/prepare`. The [worker](../../memory/preparation/src/handler.ts)
takes both ids from a saved maintenance event. Keep the response body empty of
private data. Return `503` when the outcome is uncertain, the request is
invalid or preparation is unavailable. Both this route and the child start route
use `recordIdSchema` from Events for each id. A recorded refusal returns `200`
so the worker can stop retrying that night.

## Saved child start admission

The internal [child start route](commands/src/decision-child-start.ts) accepts a signed computer pass
and three ids on `POST /child-start`. These identify the conversation, turn and thread.
It takes the assistant, computer and generation from the pass.
Use `ChildStartRequest` from `@opencrane/models-decisions-commands/types` for the callback in Server.
The [private route settings](commands/src/decision-operations.types.ts) pair the silo from the
budget actor with the configured issuer. The request cannot override either.
The models process runs `startRecordedChild` with its single budget actor. That
command verifies the saved computer report and original child intent before allocating or
recovering the root. It checks current model and access records, the exact prepared thread,
remaining root cents and any saved root Stop before saving the computer turn start. The
route returns only the admitted binding. Failures return a fixed unavailable response;
they expose no private input or token. Duplicate commands cannot create a second root or
computer start. The caller may repeat an acknowledgement after a lost reply, while the
computer journal prevents another native start.
