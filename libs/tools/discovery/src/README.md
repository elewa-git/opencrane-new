# Reading a complete catalogue

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool discovery](../README.md) › Reading a complete catalogue

**Choosing tools for an assistant**

Contact the registered service → **Read each page of tools** → Assemble the list for review

A service can fail before it returns its first tool, or halfway through a long list.
Discovery reads each requested page and explains which individual tools cannot be reviewed.
That helps a reviewer tell a broken connection from a faulty tool.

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

The catalogue agent decides when to ask for the next page and uses the checked replies to
build the complete list.

[Isolation](../../../isolation/README.md) handles HTTPS.
[Protocol](../../../protocol/tools/requests/README.md) supplies the JSON-RPC and MCP versions.
[Message fields](../../../protocol/json/README.md) keep additional JSON values intact.
[Catalogue records](../../../events/tools/catalogue/README.md) supply the saved
field checks and the longest permitted lifetime for the complete list.
[The catalogue agent](../../../agents/catalogue/README.md) decides when to request the next page.

### Business logic

```mermaid
flowchart TD
  decision{"Can this tool be reviewed?"} -->|Yes| yesPath["Pass on its definition"]
  decision -->|No| noPath["Report the refusal reason"]
```

- Every reply must match the version and identifier of the request that asked for it.
- Each tool is checked against its original definition, and a refused tool is reported with
  a reason.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
