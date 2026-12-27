# Tool dispatch

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Tool dispatch

**Using an approved tool**

Check the tool's destination → **Approve the exact request** → Send it and record the outcome

## What this is

An approved request still needs to reach the right service. This package checks the
destination before anything is sent, then helps explain what happened afterwards. For
example, a refused connection and a timeout while waiting leave different records.

## Where it fits

Server checks the built-in Memory destination at startup. When an agent needs Memory, Agent
Gateway selects that destination, Approver signs the operation and Gateway sends the
request.

This [Tools](../README.md) package checks configuration and sends the
signed preparation for a Memory call from Gateway. The
[Server](../../../apps/server/src/models/launch/models-memory.ts) reads the built-in
Memory destination at startup. [Models](../../models/main/src/mcp-dispatch.ts)
uses the same fields when it binds an approved request to a destination.
[Tool calls](../../events/tools/calls/README.md) defines the outcomes a reader can report.
Only the [Agent Gateway](../../../apps/agent-gateway/README.md) sends the
agent's request. Parsing a route never opens a connection or grants access.

```mermaid
flowchart LR
  server["Server<br/>Memory settings"] -->|host and generation| route["Tools<br/>route check"]
  route -.-> ids["Events<br/>identifiers and dispatch evidence"]
  models["Models<br/>permit"] -.-> route
  gateway["Agent Gateway<br/>agent request"] -->|consume permit| models
  gateway -->|signed preparation| memory["Built-in Memory"]
```

### Business logic

- A destination must name one service, one connection and one host with a port, so a full
  web address is rejected as a configuration error.
- Checking a destination never opens a connection or grants access.
- A signed Memory request is sent once, and a redirect ends preparation because another
  receiver could obtain the request.
- An uncertain result, such as a timeout, cannot justify a retry.

<details>
<summary>Technical details</summary>

Check the destination of a permitted tool call. A computer asks the Agent
Gateway to use a tool. A destination tells the gateway which service can
receive the request after approval. A separate check interprets what the gateway
or remote adapter saw when it tried to send the request.

</details>

## What it is responsible for

- Distinguish a response from a refusal or an uncertain result. Only the
  remote adapter can supply evidence that it sent a request.
- Check that a destination names one service, one connection and one host with a port.
- Name the private header that carries one permit to the gateway receiver.
- Recognise the optional generation and header used to check which version will receive the call.

## Processes it handles

**Memory starts.** The installer supplies a host, port and generation. Server
checks the settings together before making the route available to the gateway.

**An agent needs Memory.** Gateway selects the local destination.
Approver signs the operation and generation. Gateway sends that request once
and checks the reply. Following a redirect could give the signed request to
another receiver, so a redirect ends preparation.

**A connection fails.** A refusal before sending leaves a different record
from a timeout while waiting. An uncertain result cannot justify a retry.

**A setting contains a URL.** The route check rejects the scheme and path.
The caller can report the configuration error before an agent needs the tool.

## How to run or test it

Run the package checks from the repository root. The examples use no live service.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-dispatch
nice -n 10 npx vitest run libs/tools/dispatch/test
```

Check a destination before attaching it to a permit.

```ts
import { mcpDispatchRouteSchema } from '@opencrane/tools-dispatch/route';

const destination = { serverId: 'memory', connectionId: 'server', upstream: 'memory:9001' };
const route = mcpDispatchRouteSchema.parse(destination);
```

## Where to read more

See the [source guide](src/README.md), [test examples](test/README.md) and
[accepted fields](README.robot.md). [Remote tool replies](../remote/README.md)
explains the checks applied to the result of a call.
