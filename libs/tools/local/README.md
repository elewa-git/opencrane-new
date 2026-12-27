# Local MCP calls

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Local MCP calls

**Using a tool in chat**

Gateway checks permission → **Send request to installed tool** → Agent reads the reply

## What this is

An assistant sometimes needs a tool installed in its own silo, such as Memory when it looks
up a fact. An operator may replace that tool after a request is approved. The sender
therefore delivers the request with version details, so the tool can refuse work approved
for its predecessor.

## Where it fits

The dispatcher in Agent Gateway checks access and uses up the permit, then calls this sender
and passes the streamed reply back to the agent.

This [Tools](../README.md) library handles the local HTTP connection for
[Agent Gateway](../../../apps/agent-gateway/README.md). The [dispatcher](../../models/main/src/mcp-dispatch.ts)
consumes the permit and checks access before calling the sender. The receiver
checks the installed instance and tool definition together before doing any work.
Remote services that need a personal key use the [HTTPS sender](../remote/README.md).

```mermaid
flowchart LR
  caller["Models<br/>permitted tool call"] -.-> sender["Tools local<br/>HTTP sender"]
  sender -.-> route["Tools dispatch<br/>reviewed destination"]
  sender -.-> protocol["Protocol<br/>MCP request fields"]
  sender -->|send one request| receiver["Local MCP<br/>installed tool"]
```

### Business logic

- Each approved request is sent once, with its original bytes and a signed Memory pass when
  the caller supplies one.
- If an operator has replaced the tool, the new one must refuse the old request, and the
  sender returns that refusal without trying again.
- A stalled connection is closed without a repeat, because the operation may already have
  succeeded.
- Any decision header added by the tool is removed before the reply goes back.

## What it is responsible for

- Send the approved request bytes to the selected connection once.
- Include a signed Memory pass when the caller supplies one.
- Remove any decision header supplied by the tool before returning its reply.
- Close a stalled connection without repeating an operation that may have succeeded.

## Processes it handles

**An agent asks Memory for a fact.** Gateway checks the request and supplies
a short-lived pass. The sender posts the request to the installed Memory
receiver and streams its reply back to the agent.

**An operator replaces a tool.** The new receiver sees a different instance
number on a request approved for its predecessor. It must refuse the call.
The sender returns that refusal without trying the replacement.

## How to run or test it

Run from the repository root. The [dispatch tests](../../../tests/integration/models/mcp/test/mcp-dispatch.test.ts)
use local HTTP receivers and a disposable event log.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-local
nice -n 10 npx vitest run tests/integration/models/mcp/test/mcp-dispatch.test.ts -t 'sends original bytes'
```

Once the dispatcher has checked the route, permit and exact request bytes,
it hands the open response to the sender.

```ts
import { forward } from '@opencrane/tools-local';

forward(route, permit, body, res, memoryContext);
```

## Where to read more

- [The delivery contract](README.robot.md) lists the required checks and failure behaviour.
- [The source guide](src/README.md) shows where route and request fields come from.
- [Why agents use a gateway](../../../docs/adr/0002-gateway-agentgateway.md) explains the network boundary.
