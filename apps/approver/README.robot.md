# Approver listener contract

## Startup

The [shared launcher](../../infra/dev-stack/private-services.ts) calls
[startDecision](src/main.ts) after Agent Gateway opens its tool receiver.
Pass one [settings object](src/main.types.ts) after acquiring the silo lease.
The leader supplies the
budget actor, service identity, authorisation binding, verification settings,
tool settings and network relays. Agent Gateway supplies the permit issuer.
Keep the same actor during shutdown.

The supplied port is `MODEL_DECISION_PORT`. Tests may pass zero. Bind only
to `127.0.0.1`. Wait for the listening event before returning the URL,
model list and close function. Binding errors reject startup.

## Personal key approval

The [launcher](../../infra/dev-stack/private-services.ts) plugs
[personalKeyApproval](src/personal-key.ts) into Agent Gateway. This check runs
in the current shared process. It receives the member, silo, MCP server,
connection and saved stream sequence. Validate this [reference](../../libs/tools/credentials/verification/src/check.ts)
before looking up any grant. Reject another silo, a stale or expired
catalogue, a lost grant and any tool outside the published read-only review.
Before the first access check, record the latest event position. Use the [saved review](../../libs/models/main/src/bearer-connections.ts) to
bind the member and the complete published registration to a digest. Gateway calls
`confirm` after DNS. Within the final two-second authority check, reject any
change since that position on the member, ownership, grant and relevant team
streams. Check the original publication sequence and expiry as well. An
unrelated event cannot invalidate a check. A new grant or later publication
only allows a new request. Never accept a key or start a network call to the MCP here.

## Request handling and shutdown

Import the handler from `@opencrane/models/decision`. The listener reads prices
from `@opencrane/models/pricing` and reports failures through
`@opencrane/observability`. The shared listener types are available from
`@opencrane/models/decision-types`.

[Models](../../libs/models/main/src/admission/README.robot.md#private-listener-routes)
describes current internal routes. Approver returns `404` for the four
[signed commands](../agent-gateway/README.robot.md#signed-service-commands),
`/maintenance/prepare`, `/dispatch/mcp/`,
`/settle` and `/computer-lost`. The [Budget listener](../budget/README.robot.md)
accepts the two settlement requests from the dispatcher.
The gateway receiver checks the permit against the approved body and route.
The current single-use dispatch checks require the same process
for authorisation and dispatch. A separate deployment must preserve that check
across replicas before receiving traffic.

Call `close()` to close active requests and wait for the server to stop.
Closing a stopped listener succeeds. Run the [socket test](test/decision-listener.test.ts)
for the pending request and repeated close cases. Use the
[launcher tests](../server/test/models/startup/models-main.test.ts) to check writer recovery.
