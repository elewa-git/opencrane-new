# Reading a complete catalogue

A request can fail before the service returns its first tool or between pages.

## What it is responsible for

Read the requested pages and explain which individual tools cannot be reviewed.

## Main files

- [remote.ts](remote.ts) checks the version, request identifier and reply.
- [inventory.ts](inventory.ts) checks the original JSON for each tool definition.
- [inventory.validator.ts](inventory.validator.ts) checks requests, replies and definitions.
- [inventory.types.ts](inventory.types.ts) describes callbacks and refusal reasons.
- [Protocol](../../../protocol/tools/requests/src/inventory.types.ts) names the
  two catalogue requests and the cache choices for each reply. The
  [tool name validator](../../../protocol/tools/requests/src/name.ts) also checks
  any name included in a refusal.

## How it connects

[Isolation](../../../isolation/README.md) handles HTTPS.
[Protocol](../../../protocol/tools/requests/README.md) supplies the JSON-RPC and MCP versions.
[Message fields](../../../protocol/json/README.md) keep additional JSON values intact.
[Catalogue records](../../../events/tools/catalogue/README.md) supply the saved
field checks and the longest permitted lifetime for the complete list.
[The catalogue agent](../../../agents/catalogue/README.md) decides when to request the next page.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
