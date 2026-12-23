# Personal tool accounts

## What this is

Renew a member’s tool connections before a chat turn starts.
A member can connect several services to their assistant. If one sign-in
expires, the other services can still be available for the turn.

## Where it fits

This part of [Tools and accounts](../README.md) runs in the
[Server chat bridge](../../../apps/server/src/chat/bridge-conversation.ts).
Server supplies the renewal operation from [Models](../../models/README.md).
The account package calls it for each candidate and uses
[Observability](../../observability/README.md) to report failures.
The bridge still checks which tools the member is allowed to use.

```mermaid
flowchart LR
  bridge["Server · chat bridge"] -.->|supplies member and services| accounts["Personal tool accounts"]
  accounts -.->|renews one connection| models["Models · OAuth renewal"]
  accounts -.->|records a failure| logs["Observability"]
  accounts -.->|returns remaining services| bridge
```

## What it is responsible for

- Ask for renewal separately for each service.
- Preserve the order of the services that remain available.
- Report a failed renewal and leave that service out of the result.

## Processes it handles

**A member sends a message.** Server prepares the candidate services before
the time limit for reading tool permissions begins. A successful renewal
leaves the service available for that check.

**One connection fails.** The bridge gets the other services in their original
order. It cannot use an old token from the failed connection for that turn.

## How to run or test it

Run from the repository root. The bridge tests use local test services.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-accounts
nice -n 10 npx vitest run apps/server/test/bridge-turn-tools.test.ts
```

The caller supplies a renewal function for services that need one.

```ts
import { prepareOAuthToolServers } from '@opencrane/tools-accounts';

const candidates = await prepareOAuthToolServers(servers, memberId, renew);
```

## Where to read more

- [Source guide](src/README.md) links the bridge and renewal operation.
- [Renewal rules](README.robot.md) explain ordering and errors.
- [Secrets](../../secrets/README.md) explains who holds credentials.
