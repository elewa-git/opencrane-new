# Agent Gateway connections

## Catalogue page permission

[Installation](src/discovery/install-worker.ts) keeps the first registration on the
private lease. [Refresh](src/discovery/remote-catalogue-watch.ts) keeps the current
policy revision. For each description or list page, [check the reply](src/discovery/approval.ts)
from the local Approver. Use a new request ID and match every field in the
[reference](../../libs/tools/catalogue-approval/README.robot.md) before DNS.
The page cursor stays in Gateway. Cancellation or a two-second timeout stops
the read. The exact built-in Memory registration renews locally.

## Website permission tests

The [disposable installation](../../infra/dev-stack/test/website-permission.ts)
starts a [private website listener](src/permissions/website-listener.ts).
Verify the incoming Admin API connection and outgoing Approver connection
before opening a socket. Require separate private keys and issuing authorities.
With a namespace, bind to one Pod IP and contact only
`approver.<namespace>.svc`. Omit both settings for a local test.
The installed Gateway starts no website listener.

[Website checks](src/permissions/websites.ts) require an Approver operation.
Check the silo before forwarding a copy of the validated request. Reject a
mismatched answer or a cancelled check. Never forward the website list,
browser session or a caller-selected address. The signed command listener
and personal key service have no route for this check.

## Startup and ownership

The [launcher](../../infra/dev-stack/private-gateway.ts) supplies
[startRelays](src/relay-listener.ts) to the [models process](../server/src/models-main.ts).
Call it once while [Budget](../budget/src/main.ts) holds the silo lease.
Gateway pairs `createRelayListener` with [receipt recovery](../../libs/isolation/network/relay/src/egress-startup.ts)
and gives the private listeners the same registry for the life of that lease.
Cancellation closes the ports immediately. If the process stops before or
during recovery, finish checking the saved receipts and return a registry
that refuses every new permit. At shutdown detach the cancellation listener,
then wait for the final receipts and access checks before releasing the lease.
There is no public route or separate Kubernetes Service for these sockets.

## Personal key verification

[The key listener](src/credentials/listener.ts) requires a client certificate from
the installation’s dedicated CA with subject `CN=opencrane-server`.
Only accept POST `/personal-keys/verify` with an explicit JSON length of 1–16,384 bytes.
Use the [private contract](../../libs/tools/credentials/verification/README.robot.md).
Close after one request. Do not send diagnostics or the key in a reply. The
[role tests](test/credentials/verification.test.ts) use two independent issuers.

[Gateway](src/credentials/identity.ts) removes the candidate, validates the
remaining identifiers and sequence and rejects extra fields before asking
[Approver](../approver/src/personal-key.ts) for permission to use the saved registration.
The [agent](../../libs/agents/personal/verification/README.robot.md) receives
only the tool name. It requests that tool with empty arguments. Resolve the pinned
address and confirm permission before building the bearer header. Start
the two-second limit before confirmation. Pass it and the saved catalogue
expiry to the [HTTPS client](../../libs/isolation/network/https/src/remote-https.ts).
A late handshake cancels the send. After a timely send, the response still
uses the original request timeout. Never retry.
Reject more than 16,384 bytes, invalid UTF-8, ambiguous JSON, a different request
id, a failed result, a malformed subject or an echo of the key. Record only
[known failure labels](../../libs/tools/credentials/personal/src/diagnostic.ts)
here. Use the [shared refusal](../../libs/tools/credentials/registration/README.robot.md#safe-refusal)
internally when the identity check is unavailable. Return an empty failure
response so Server cannot log the underlying reply.
[Protocol tests](test/credentials/bearer-identity.test.ts) use a local HTTPS MCP.

## Reference-only approval client

The [packaged launcher](../../infra/dev-stack/private-approval.ts) requires
`PERSONAL_APPROVAL_PORT` and `PERSONAL_APPROVAL_NAMESPACE` alongside the
existing `GATEWAY_KEY_CHECK_PORT`. Load only the approval authority and Gateway
client identity from `PERSONAL_APPROVAL_CA_FILE`, `PERSONAL_APPROVAL_CERT_FILE`
and `PERSONAL_APPROVAL_KEY_FILE`. Keep `PERSONAL_APPROVAL_POD_IP` with the
Approver listener. Refuse incomplete settings and combined launch modes.

The [client](src/credentials/approval.ts) derives `approver.<namespace>.svc`
from the verified namespace. Only isolated test clients may omit the namespace
when connecting to a private loopback port.
Reject malformed names before DNS. Require that name in Approver's certificate
before sending a member reference. Verify the echoed nonce and look up
the reviewed tool in this silo's saved registration. Compare the complete
review digest before starting DNS. Return the fresh challenge on this same
socket after the lookup. Require both matching nonces and the original catalogue
expiry before releasing the pending send. A stalled or closed connection must
abort the lookup. Never resume a failed exchange or fall back to a local check.

[The protocol](../../libs/tools/credentials/approval/README.robot.md#reference-approval-between-separate-services)
carries no credential or address. The [launcher](../../infra/dev-stack/private-services.ts)
uses an in-process check only on the owner and Compose stacks. The
[exchange tests](../approver/test/approval-exchange.test.ts) cover both
packaged model modes, listener loss and incorrect identities.

## Signed service commands

[The command listener](src/commands/listener.ts) binds to `127.0.0.1` using
`GATEWAY_COMMAND_PORT`. Supply a distinct port per installation. Tests use
temporary addresses. The launcher fails if a configured port is missing or
already in use and closes the sockets it opened. Server receives
`GATEWAY_COMMAND_URL`. Computers and browsers receive neither setting.

The [launcher](../../infra/dev-stack/private-services.ts) calls
[commandRoutes](../../libs/models/gateway/service-commands/src/gateway-commands.ts) to bind
four operations to the current leader. The command listener receives only these
functions. The writer, issuer and provider settings stay with the handlers.
Each operation validates its own signed input and silo. Even a direct call to
the verification function cannot use the provider key release path.

| POST path | Authority and action |
| --- | --- |
| `/budgets` | Check the member and signed change before the writer can update the ceiling. |
| `/providers/verify` | Check the reviewed revision. Only the verification agent may send the paid request with a permit. |
| `/personal-plan` | Check the member and account command before linking or confirming a plan. |
| `/child-start` | Verify the computer generation and look up the saved child request. |

The launcher still checks a spending change in the same process. To exercise
the private route, supply [budgetClient](src/commands/budget.ts) as the `budget`
handler with a private port and the dedicated
[Gateway identity](../../libs/budgets/commands/README.robot.md#private-budget-connection).
Supply a namespace as the third argument to `budgetClient` to use
`budget.<namespace>.svc`. The client derives the name before opening the
socket. A full hostname, invalid label or certificate for a different name
cannot redirect the request. Omit the namespace for the loopback test.
Forward only the signed body and authorisation header to `POST /budgets`.
The [byte reader](../../libs/models/decision-request/README.robot.md) refuses
a byte order mark, malformed UTF-8, trailing bytes and duplicate JSON fields
before opening the connection. No retry, redirect or local fallback is allowed. Propagate only
200, 400, 403, 409, 422 or 503 with a bounded JSON reply. Lost connections
and invalid replies return a refusal with 503. Server checks the receipt.

Keep credential release under `/authorize/providers/` on Approver. The
[isolation tests](../../tests/integration/models/decision-commands/test/decision-internal.test.ts)
check both directions. The command listener drains accepted work before
the launcher releases the writer lease.

If a private handler fails before sending headers, the listener returns an empty
503. After headers it interrupts the response. Log only the error name because
a signed request can contain confidential data. Shutdown waits for accepted work.

## Gateway usage file

The [launcher](../server/src/models-main.ts) supplies a directory and one
reporter for the active Budget lease. [The reader](src/usage/reader.ts)
gives the child its `usage.jsonl` path. Each `poll()` continues at the first
byte the writer has not confirmed. Give the same reader one `finish()`
call after the child has stopped and the launcher has checked the original
lease. Fail shutdown on unconfirmed delivery, an incomplete line or loss
of a file already read. Both operations use the
[same line checks](../../libs/models/decisions/README.robot.md#gateway-configuration-checks-and-call-usage).

A replacement starts at byte zero. The writer checks each report against
the saved permit. Replaying the file cannot authorise a dispatch. The
cursor lives in memory. This does not recover unsaved bytes after a crash.

## Private usage reporter

[usageClient](src/usage/client.ts) submits one checked provider report over
mutual TLS. Only the [disposable fixture](../../infra/dev-stack/test/usage.ts)
selects it. The installed launcher still calls the writer locally.
Keep tool observations and denials in the Gateway's own log.

Use a dedicated Gateway usage certificate and the corresponding Budget
issuer. The optional installation namespace selects `budget.<namespace>.svc`
instead of loopback. Each `POST /usage` has a five-second deadline. Send no
member token, price, tariff or amount. Expect HTTP 200 and exactly one `id`
matching the permit. Reject a redirect or malformed, oversized or ambiguous
receipt. On failure leave the cursor at this record. Do not retry within the
client or switch to a local writer. [The client tests](test/usage/README.md)
count connections and verify service names and refusal of plain HTTP.
See [Budget](../budget/README.robot.md#private-provider-evidence).

## Agent Memory preparation

[The tool listener](src/tool-listener.ts) supplies Approver with a function
that captures one [Memory destination](../../libs/tools/dispatch/README.robot.md).
The current generation goes into the signed claims. A later route change cannot
retarget this request. The [listener test](test/tool-listener.test.ts) changes
the address after binding and checks that a 307 cannot forward the signed pass.

## Nightly Memory preparation

The [private launcher](../../infra/dev-stack/private-services.ts) gives
[startMaintenance](src/maintenance-listener.ts) the installation's
`GATEWAY_MAINTENANCE_PORT`. The [receiver](../../libs/memory/preparation/README.robot.md)
accepts only `POST /maintenance/prepare`. The worker receives the corresponding
`GATEWAY_MAINTENANCE_URL`. This listener cannot approve or dispatch tool calls.
Shutdown stops new requests, interrupts incomplete uploads and waits for checks
already running before Budget releases the lease.

## Gateway process

The [app entry point](src/main.ts) receives [gateway settings](../../libs/models/gateway/runtime/src/gateway.types.ts).
Before launch, [Models](../../libs/models/gateway/runtime/src/gateway-process.infra.ts) verifies
the SHA-256 digest of the executable and writes the routes with mode `0600`.
The app starts that file directly with `-f` and the configuration path.
Only `PATH`, `NO_COLOR` and `RUST_LOG` enter the child environment.
The child has no standard input. Models reads stdout for usage, filters stderr
and waits for both the readiness endpoint and the request port.
Shutdown drains the output before the budget leader releases its lease. A rejected
usage record or a failed append makes `stop()` fail even after the last health check.

## Catalogue installation

For a hosted tool only [install-worker.ts](src/discovery/install-worker.ts) may import
`reviewHostedRegistration` from `@opencrane/tools-credentials-startup/review`.
Supply the original saved event. [Startup checks](../../libs/tools/credentials/startup/README.robot.md)
record any refusal against that position without asking the tool for a description.

[Start discovery](src/discovery/main.ts) with the tool listener. Use its silo,
event store and remote transport. The Fastify instance accepts requests only
through injection. It never listens on a port. The installation agent can read
tool descriptions. The result requires review before publication. It grants
no permission to run a tool. Closing the listener stops polling and waits for
the active check before the leader releases its connection. A failed socket
close still runs the installer shutdown. Concurrent callers wait on the same
promise. The [shutdown rules](../../libs/models/lifecycle/README.robot.md)
preserve both failures if neither resource closes cleanly.

Failed reconciliation records an ordered list of fixed cause labels.
It distinguishes event-store outages, invalid registrations and unconfirmed discovery
appends without logging exception messages, stacks, credentials or tool arguments.
Its expiring in-memory identity alone admits POST
`/internal/mcp/:serverId`, bound to that registered server and limited to
`server/discover` and `tools/list`. Computers have no such identity. This route
selects its endpoint from events, strips caller headers and never invokes tools.
Each run resumes after its last completed event position. A registration advances that
position only after its discovery check finishes. A failed read or discovery keeps
unfinished work pending.
Restart reads from the beginning and reconciles unfinished registrations. Terminal
evidence is never rediscovered by this worker. PostgreSQL replay only rebuilds the register.
[The history test](../server/test/tools/installation/install-worker-history.test.ts) checks 1,000 old catalogue checks across repeated
runs and an interrupted read. Each old event is delivered once while the worker runs.

## Catalogue refresh

[The private launcher](../../infra/dev-stack/private-gateway.ts) supplies the
[monitor](src/discovery/remote-catalogue-watch.ts) and the gateway process together.
The monitor shares the lease connection for registration reads. It uses
`@opencrane/tools-catalogue/monitor` for freshness decisions and calls the
remote inventory client only for a matching registration. The bundled Memory
policy stays local. Stop the timer and abort pending work on loss of leadership.
See the [limits and failure cases](../../libs/tools/catalogue/README.robot.md#keeping-the-catalogue-current).

Run [monitor tests](test/discovery/remote-catalogue-watch.test.ts) with the NATS binary
and a disposable database at `PG_TEST_URL`. The tests supply the remote network.

## Personal dispatch startup

[The private launcher](../../infra/dev-stack/private-gateway.ts) calls
[personalDispatchOptions](src/credentials/personal-dispatch.ts) once under the
budget lease. `prepareGatewayTools` keeps the reader for the Gateway tool listener.
The shared Server settings supply routes, catalogue checks, leadership checks,
the last acknowledged configuration and an optional test network. The child
command has its own listener. A caller cannot enable dispatch by adding a reader
to those settings. Keep this operation separate from the key verification listener.
If `CONNECTION_CUSTODY_FILE` is absent or yields no store, return no credential
operations. Otherwise bind `readAccessMaterial` to its store for dispatch and
use `MCP_OAUTH_CONFIGURATION_FILE` for the sign-in settings reader.
[Renewal](../../libs/tools/accounts/personal/src/oauth-refresh-runtime.ts) gets
its own operations to update a saved account. Only the final MCP adapter
attaches a credential to a request.

Startup receives a bound profile lock from the separate pool and
[the renewal operations](../../libs/tools/accounts/README.robot.md#personal-renewal).
Read account changes with `readStream`, check stream positions with `head`
and record a conditional renewal with `append`. Use the original store clock
for deadlines. The caller keeps the budget writer, general database queries,
stream provisioning and subscriptions.
[Dispatch tests](test/credentials/personal-dispatch.test.ts) check the exact
reader and lock before and after a renewal check.

## Tool permits

For a request under `/dispatch/mcp/`, take the permit before waiting for
the body. A second request cannot use that permit while the first upload
is still open or after a parsing failure. Check the original deadline and
request digest after reading the body. Reject a leading UTF-8 byte order mark
before decoding so that the approved request cannot gain extra bytes.
Leave unrelated paths outside this check.

For a published MCP, send only when the event store confirms that this attempt
saved `tool.dispatch_started`. A receipt for a previous write cannot authorise
another send. A receipt without the local outcome is also insufficient.
Leave the original call open for its own evidence in both cases.

For remote calls, [the adapter](../../libs/tools/remote/src/exchange.ts)
receives the approved bytes and destination. The credential broker supplies
a personal key only after checking the saved release and current access.
The adapter attaches it to the outgoing HTTPS request and filters the response.
The [single-use test](../server/test/conversations/turns/tools/personal-key-dispatch.test.ts)
checks that issuing a permit and replaying it cannot read another key.

[startToolListener](src/tool-listener.ts) binds the loopback port assigned by
[the launcher](../../infra/dev-stack/private-services.ts) through
`TOOL_DISPATCH_PORT`. It fails if that port
is occupied. Only tests ask the operating system to choose a port.
[The launcher](../../infra/dev-stack/private-services.ts) passes the listener
the silo id, the event store and one `admitDispatch` operation.
[Models](../../libs/tools/mcp/sender/src/mcp-dispatch.ts) keeps this call on the
current writer's queue. The writer runs the access check after the wait.
The listener receives no reference to the writer or its account state.
It returns the address, a shutdown function, permit operations and
`personalPreparation`. Approver can check the installed catalogue, bind the policy,
bind the Memory route and issue a permit. Personal preparation gives it only
`loadConfiguration` and, when installed, `preparePersonalOAuth`. Create fresh
functions for each request so their properties cannot expose the broker.
The [listener tests](test/tool-listener.test.ts) check the actual installed settings
and late changes to these operations. Keep the receiver private. Only paths under `/dispatch/mcp/`
reach [the permit check](../../libs/tools/mcp/dispatch/src/mcp-dispatch-request.ts).
Other paths return `404`. Missing and invalid permits return `403`.
Shutdown interrupts incomplete requests and releases the port.

## Socket lifetime

[createRelayListener](src/relay-listener.ts) uses Node's TCP server.
`open()` binds port zero on `127.0.0.1`, waits for the listening event and
returns the assigned address as `host:port`. It releases the reference that
would keep Node alive. The caller owns shutdown even when binding fails.

The [registry](../../libs/isolation/network/relay/src/egress-relay.ts) checks
the permit, owns the accepted sockets and calls `close()` when the reservation
ends. A refused bind consumes the permit. Never reuse its address for a retry.

## Verification

The [launch test](test/launch.test.ts) rejects an unexpected binary before any
configuration is written. [Process tests](test/gateway-start.test.ts) check
readiness, usage and which startup failures an operator can see.
The [local test](test/relay-listener.test.ts) connects to the returned port,
checks the local address and requires a new connection to fail after shutdown.
It uses a private NATS stream to check the final receipt on cancellation or a
failed bind. It also checks refusal of an unsafe directory and listener removal.
[Relay tests](../../tests/integration/models/egress/test/egress-relay.test.ts) exercise
expiry, revocation and repeated use. The [packaging check](../../infra/package/runtime-context.test.mjs)
removes the listener from a copy of the runtime and expects the launcher import
check to fail.
