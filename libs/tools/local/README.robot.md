# Local delivery contract

## Caller

Import `forward` from `@opencrane/tools-local` and `LocalRoute` and `LocalPermit`
from `@opencrane/tools-local/types`. The [dispatcher](../../models/main/src/mcp-dispatch.ts)
must consume the permit once, match the original bytes to its digest, check
access and confirm the installed route before calling. An address supplied
by the client cannot select the destination. This library has no listener,
credential store, permit cache or event writer.

## Request

Send a single HTTP POST to `/mcp/{serverId}/{connectionId}` on the configured
`upstream`. Require the receiver to compare both the [revision and generation](../dispatch/src/route.ts)
atomically before execution. The permit supplies the request ID, tool name
and schema digest. Only a tool call carries a non-empty `mcp-name`. Use the
[catalogue request contract](../../protocol/tools/requests/README.robot.md#catalogue-discovery)
for the empty name on a catalogue read.
Pass a signed Memory context through `x-memory-context` when supplied.
Never send a personal account key over this connection.

## Reply

Stream the upstream status and headers, removing the
[decision header](../../protocol/gateway/README.robot.md) `x-opencrane-decision`.
Use 502 for a missing status. After 30 seconds of socket inactivity, destroy
the upstream request. A request error before headers returns 504. An error
after headers closes the incomplete response. Do not follow redirects or
retry. A lost response leaves the result uncertain.

## Verification

Use the [dispatch tests](../../../tests/integration/models/mcp/test/mcp-dispatch.test.ts) for
unchanged bytes, stale generation, stale revision and concurrent permit use.
Run the [dependency checks](../../../scripts/dependency-graph.test.mjs)
to keep this sender independent of Models, remote delivery and approvals.
