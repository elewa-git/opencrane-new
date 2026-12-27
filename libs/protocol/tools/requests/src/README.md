# Tool call fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Tool requests](../README.md) › Tool call fields

**Approving an assistant's tool call**

Receive a tool request → **Read its arguments and conversation** → Pass it to the policy check

Before anyone can decide on a tool call, the service must know what the assistant asked for
and in which conversation. These checks read those details from one request. They also
recognise requests that only read the tool catalogue.

## What it is responsible for

Check the message shape and thread. Leave access and budget decisions to Models.

## Main files

- [Request](request.ts) owns the versions, request IDs and empty name for catalogue reads.
- [Tool names](name.ts) check a name without loading the rest of the catalogue.
- [Discovery](inventory.types.ts) names the two catalogue requests and
  the cache choices for their replies.
- [Call](call.ts) checks arguments and the thread named by the agent.

## How it connects

Models uses the checked details to apply policy, and the reply check uses them to confirm
that an answer belongs to the request.

[Models](../../../../tools/mcp/policy/src/mcp.ts) checks policy.
[Tools](../../../../tools/remote/src/reply.ts) checks that a reply belongs to this request.

### Business logic

```mermaid
flowchart TD
  decision{"Is it a catalogue read?"} -->|Yes| yesPath["Use the catalogue rules"]
  decision -->|No| noPath["Check the tool call"]
```

- The message shape and conversation are checked here.
- Access and budget decisions remain with Models.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
