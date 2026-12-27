# Tool call fields

Read the arguments and client details that identify one request.

## What it is responsible for

Check the message shape and thread. Leave access and budget decisions to Models.

## Main files

- [Request](request.ts) owns the versions, request IDs and empty name for catalogue reads.
- [Tool names](name.ts) check a name without loading the rest of the catalogue.
- [Discovery](inventory.types.ts) names the two catalogue requests and
  the cache choices for their replies.
- [Call](call.ts) checks arguments and the thread named by the agent.

## How it connects

[Models](../../../../models/main/src/mcp.ts) checks policy.
[Tools](../../../../tools/remote/src/reply.ts) checks that a reply belongs to this request.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
