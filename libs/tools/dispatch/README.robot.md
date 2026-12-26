# Tool dispatch contracts

## Destination

Import `mcpDispatchRouteSchema`, `toolRevisionHeader` and `toolGenerationHeader`
from `@opencrane/tools-dispatch/route`. The receiving service checks the reviewed
definition in `x-opencrane-mcp-revision` and the installed instance in
`x-opencrane-mcp-generation` before executing a local call.
Require `serverId` and `connectionId` to satisfy the
[record identifier](../../events/fields/src/ids.ts) rules. Require `upstream`
to contain a host made of word characters, dots or hyphens and a colon
followed by one to five digits. The check covers syntax only.

An optional `generation` follows the same identifier rules. If present,
`revisionHeader` must equal `x-opencrane-mcp-revision`. Reject any other fields,
including a remote locator. The dispatcher obtains that from the checked policy.

## Observations

Use the [recorded outcomes](../../events/tools/calls/README.robot.md) to interpret the result.
Import `toolObservation`, `toolObservationSchema` and `remoteEvidence` from
`@opencrane/tools-dispatch/observation`. A gateway log must name a tool route,
a request id, an instant and a duration. Round a fraction of a millisecond up.
A confirmed connection refusal proves the tool did not receive a request.
A response alone says nothing about whether the tool succeeded. Treat any
other transport failure as uncertain.

The remote adapter supplies its own evidence. Reject adapter evidence in the
gateway log. [Models](../../models/main/src/tool-dispatch.ts) checks the saved
decision and dispatch start before it appends an observation.

## Verification

Run the [package tests](README.md#how-to-run-or-test-it) and the
[Memory startup tests](../../../apps/server/test/models/models-memory.test.ts).
These use independent configuration examples. Neither requires a running gateway.
