# Tool dispatch contracts

## Destination

Import `mcpDispatchRouteSchema` from `@opencrane/tools-dispatch/route`.
Require `serverId` and `connectionId` to satisfy the
[record identifier](../../events/main/src/ids.ts) rules. Require `upstream`
to contain a host made of word characters, dots or hyphens and a colon
followed by one to five digits. The check covers syntax only.

An optional `generation` follows the same identifier rules. If present,
`revisionHeader` must equal `x-opencrane-mcp-revision`. Reject any other fields,
including a remote locator. The dispatcher obtains that from the checked policy.

## Verification

Run the [package tests](README.md#how-to-run-or-test-it) and the
[Memory startup tests](../../../apps/server/test/models-memory.test.ts).
These use independent configuration examples. Neither requires a running gateway.
