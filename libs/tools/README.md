# Tools and accounts

## What this is

Tools connects an assistant to actions offered by other services.
An administrator reviews which actions to make available. A member may
then need to connect a personal account before an assistant can use a
particular action on their behalf.

## Where it fits

[Tools and accounts](../../docs/architecture/areas.md#tools-and-accounts)
connects the organisation's catalogue to the tools available in each chat.
The [server](../../apps/server/src/integrations/install-worker.ts) asks
what a remote service offers. Server and Ops import the operations through the
[main package](main/README.md).

| Package | When to use it |
| --- | --- |
| [Catalogue](catalogue/README.md) | Check the tools a service offers, prepare gateway settings and stop a saved run. |
| [Accounts](accounts/README.md) | Renew the signed-in member’s connection for the next chat turn. |

The package runs inside Server and [Ops](../../apps/ops/src/worker.ts).
A publication is an event in NATS JetStream. A PostgreSQL lock keeps the
worker preparing new settings and the worker delivering them in order.
[Models](../models/README.md) checks permission for each actual call.

```mermaid
flowchart LR
  server["apps/server<br/>setup and chat"] -.-> tools["libs/tools<br/>catalogue and accounts"]
  ops["apps/ops<br/>publication worker"] -.-> tools
  tools -.-> isolation["libs/isolation<br/>stop the matching tool instance"]
  tools -.-> store["libs/event-store<br/>published tool lists"]
  tools -.-> models["libs/models<br/>connections and permissions"]
  models -->|requests tool details| remote["Remote tool server<br/>available actions"]
  tools -->|coordinates gateway changes| db["PostgreSQL<br/>shared lock"]
```

## What it is responsible for

- Request tool descriptions without sending a member's credentials.
- Match a reply to the request and check each tool definition before review.
- Prepare gateway settings for the exact list an administrator published.
- Renew each personal account independently when a chat needs tools.

## Processes it handles

1. **An administrator adds a service.** The server requests its description
   and tool list. A reply for a different request cannot supply that list.
2. **An administrator publishes the list.** The worker checks the saved
   publication and prepares the corresponding gateway settings. The
   assistant can only use tools that pass the member's permission checks.
3. **One personal account needs attention.** The [chat bridge](../../apps/server/src/chat/bridge-conversation.ts)
   leaves out that service when renewal fails. The assistant can still use
   other approved services in the same reply.

## How to run or test it

Run from the repository root. The [chat tests](../../apps/server/test/bridge-turn-tools.test.ts)
cover a failed renewal and a repeated request for the same tool list.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools
nice -n 10 npx vitest run apps/server/test/bridge-turn-tools.test.ts
```

Ask a tool server about its capabilities. The caller supplies the stored
address, a network client and a signal to cancel the request.

```ts
import { remoteRequest, type RemoteNetwork } from '@opencrane/tools';

function discover(address: string, network: RemoteNetwork, signal: AbortSignal) {
  return remoteRequest(address, 'server/discover', undefined, network, signal);
}
```

## Where to read more

- [Why calls pass through a gateway](../../docs/adr/0002-gateway-agentgateway.md) explains routing.
- [Public imports](main/README.robot.md) link each operation to its contract.
- [Secrets](../secrets/README.md) explains where private account details live.
