# Tool permissions on a Computer

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Model and tool requests](../README.md) › Tool permissions on a Computer

**Approving an assistant's tool use**

The assistant calls a tool → **The call waits with its original turn** → An approved call can be retried

Some tool calls need a person's approval before they can go ahead. This code holds the
original call while the answer is pending and keeps it tied to the turn that made it. The
bridge can say a call is waiting without revealing its contents.

## What it is responsible for

Identify a pending call after an approval. The bridge can report that a call is
waiting without disclosing its arguments or the original request bytes.

## Main files

- [Catalogues](catalogues.ts) bind tools to a conversation or private turn.
  Reusing an address requires the same servers, definitions and ordered permissions.
- [Forwarding](forward.ts) sends the original request bytes to Agent Gateway.
  A marked refusal can request approval. Only a failed approved attempt can
  keep its request for a retry.
- [Proxy types](proxy.types.ts) describe the grant, the retained request and the
  smaller message sent to the bridge.
- [Message checks](messages.ts) bound incoming requests and gateway replies.
  They distinguish a request for approval from a final refusal.

## How it connects

The turn driver can ask about a pending call before retrying it, and the held request is
released when its connection closes.

The [local proxy](../proxy.ts) installs the grant. The [MCP proxy](../mcp-proxy.ts)
keeps the call in memory and releases the bytes when the connection closes.
The [turn driver](../../turns/driver/turn-driver.types.ts) can ask about a pending
call before retrying it.

### Business logic

```mermaid
flowchart TD
  decision{"Does the refusal allow approval?"} -->|Yes| yesPath["Ask for approval"]
  decision -->|No| noPath["Treat it as final"]
```

- The right to call a tool stays with the turn that received it.
- Reusing a tool address requires the same servers, definitions and ordered permissions.
- A marked refusal can request approval, while a final refusal cannot.
- After an approved attempt, the request can be kept for another try only if that attempt
  failed.

## How to run or test it

From the repository root, check that expired grants and other threads cannot
reuse the request.

```sh
nice -n 10 npx vitest run apps/computer/test/gateway/{mcp-proxy,private-proxy}.test.ts
```
