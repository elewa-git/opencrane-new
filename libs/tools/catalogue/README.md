# Tool catalogue

## What this is

Check a remote tool catalogue and prepare settings for a published version.
An administrator needs to know what a service offers before deciding which
tools an assistant may use. The published list must match what the administrator
reviewed, even if several workers receive the same notification.

## Where it fits

Within [Tools and accounts](../README.md), this package handles discovery
and publication. [Server](../../../apps/server/src/integrations/install-worker.ts)
asks for descriptions using the network client from [Models](../../models/README.md).
[Ops](../../../apps/ops/src/worker.ts) checks publications against the event log in
NATS JetStream. Its PostgreSQL lock keeps preparation in order with delivery.

```mermaid
flowchart LR
  server["Server"] -.->|requests descriptions| catalogue["Tool catalogue"]
  ops["Ops"] -.->|checks a publication| catalogue
  catalogue -.->|reads the saved event| store["Event Store"]
  catalogue -.->|prepares gateway settings| models["Models"]
  catalogue -->|holds the delivery lock| db["PostgreSQL"]
```

## What it is responsible for

- Request descriptions without forwarding a member’s credentials.
- Match the reply to its request and enforce size limits.
- Verify the saved publication before preparing a gateway update.

## Processes it handles

**An administrator adds a service.** Server asks what it offers. A reply with
the wrong request identifier cannot supply tools for the review.

**The administrator publishes a list.** Ops checks the complete event before
acquiring the same lock that delivery uses. If the publication was withdrawn,
the worker can stop without sending outdated settings.

## How to run or test it

Run from the repository root. The worker tests need local NATS and a disposable
PostgreSQL database in `PG_TEST_URL`.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-catalogue
nice -n 10 npx vitest run apps/server/test/inventory.test.ts apps/ops/test/gateway-configuration.test.ts
```

Supply a saved address, the network client and a cancellation signal.

```ts
import { remoteRequest } from '@opencrane/tools-catalogue';

const page = await remoteRequest(locator, 'tools/list', undefined, network, signal);
```

## Where to read more

- [Source guide](src/README.md) links the callers and the delivery code.
- [Discovery and publication rules](README.robot.md) give limits and recovery conditions.
- [Accounts](../accounts/README.md) handles the member’s own connection.
