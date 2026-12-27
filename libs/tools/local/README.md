# Local MCP calls

## What this is

Send one approved request to a tool installed in the silo.
The tool must still be running the version the agent was allowed to use.
The sender passes both version checks to the tool along with the original request.

## Where it fits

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

Run from the repository root. The [dispatch tests](../../models/main/test/mcp-dispatch.test.ts)
use local HTTP receivers and a disposable event log.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-local
nice -n 10 npx vitest run libs/models/main/test/mcp-dispatch.test.ts -t 'sends original bytes'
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
