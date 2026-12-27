# Agent tool request contracts

## Tool names

Import `toolNameSchema` from `@opencrane/protocol-tools-requests/name`.
A name contains one to 128 ASCII letters, digits, underscores, dots or hyphens.
Reject `constructor` and `__proto__`. Keep the exact case and spelling. A valid
name does not grant access to the tool.
The [OAuth settings validator](../../../tools/credentials/oauth/src/oauth-configuration.ts)
uses `toolNameFormat` for the spelling of keys in the operator's scope map. Use
`toolNameSchema` for discovery and calls. It also checks reserved names.

## Catalogue discovery

`InventoryMethod` from `@opencrane/protocol-tools-requests/inventory` names
`server/discover` and `tools/list`. Import the same name as a type to limit
a discovery callback to these two operations. Use `completeReply` and
`CacheScope` from the same module on either side of a catalogue exchange.
A page must be complete even when another page follows. A private cache
must never serve another client.

Use `inventoryToolName` from `@opencrane/protocol-tools-requests/request` for
the empty `mcp-name` header on a local catalogue request. Memory accepts an
omitted name on these two requests as well. A tool call must name the tool.

## Request and reply identifiers

Use `jsonRpcVersion`, `toolProtocolVersion` and `requestIdSchema` from
`@opencrane/protocol-tools-requests/request` for the request and its response.
The JSON-RPC version is `2.0` and the MCP version is `2026-07-28`.
An identifier is an integer or text of at most 200
characters. A matching response must preserve the type of the identifier.

## Calls and turn binding

Import `parseMcpCall` and `requireMcpThread` from
`@opencrane/protocol-tools-requests/call`. Parse the original body once.
The [JSON reader](../../../events/json/src/lossless-json.ts) rejects duplicate
fields and keeps number text in `args.canonical`. Use the decoded `call` for
validation. Do not reconstruct the bytes for an approval from that decoded copy.

Use the [call ID check](../../../events/tools/calls/src/tool-call.ts) for `callId`.
Require `tools/call`, a non-empty name, object arguments and client metadata.
Allow at most 32 capability entries
and 16,384 characters when encoded as JSON. Compare `threadId` and, when present,
`x-codex-turn-metadata.thread_id` against the verified turn before reading policy.

## Verification

The [examples](test/call.test.ts) check nested client data, number precision,
unsafe keys and two independent thread mismatches. The [gateway tests](../../../../tests/integration/models/codex/test/codex-mcp.test.ts)
cover a captured request and the subsequent decision.
