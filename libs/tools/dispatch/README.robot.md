# Tool dispatch contracts

## Destination

Import `mcpDispatchRouteSchema`, `toolPermitHeader`, `toolRevisionHeader` and
`toolGenerationHeader` from `@opencrane/tools-dispatch/route`.
The approval response supplies `x-opencrane-mcp-permit` to the private
[Gateway receiver](../../models/main/src/mcp-dispatch-request.ts) for one attempt.
The receiver removes the permit before waiting for the request body. An
unfinished, oversized or malformed upload spends that permit. A request
outside the dispatch path returns 404 without spending it. The receiver
never forwards the permit header to the tool.

The receiving service checks the reviewed
definition in `x-opencrane-mcp-revision` and the installed instance in
`x-opencrane-mcp-generation` before executing a local call.
Require `serverId` and `connectionId` to satisfy the
[record identifier](../../events/fields/src/ids.ts) rules. Require `upstream`
to contain a host made of word characters, dots or hyphens and a colon
followed by one to five digits. The check covers syntax only.

An optional `generation` follows the same identifier rules. If present,
`revisionHeader` must equal `x-opencrane-mcp-revision`. Reject any other fields,
including a remote locator. The dispatcher obtains that from the checked policy.

## Signed Memory preparation

Use `isBuiltInMemory` from `@opencrane/tools-dispatch/memory` when choosing
the local route or its permit lifetime. Require both exact identifiers.
A partial policy cannot select the built-in receiver.

Only [Agent Gateway](../../../apps/agent-gateway/src/tool-listener.ts) binds
`memoryPreparation` from `@opencrane/tools-dispatch/memory`. Look up the
built-in `memory/server` route for each request. Require a generation and
a local host and port. Capture both before signing. A remote locator fails
validation. Submit the unchanged body to `POST /mcp/memory/server/prepare`
with the preparation credential in `x-memory-context`. Never follow a redirect.
Limit history loading to ten seconds. Reject unsuccessful status codes before
reading the reply. Require exactly a UUID `preparationId` and a string
`inputGeneration`. Execution needs a new signed pass.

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
