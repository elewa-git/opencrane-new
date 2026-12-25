# Correcting and forgetting a fact

## What this is

Check requests to correct or forget a saved Memory fact.
Each request names the revision that the member or assistant saw. If a
different revision is current, the service must refuse the change.

## Where it fits

[Web](../../../../apps/web/state/memory/README.md) prepares a request.
[Server](../../../../apps/server/src/memory/README.md) passes it to
[Memory changes](../../../memory/changes/README.md), which checks access,
reads the request and decides whether it may record a change. The
[Memory contracts](../README.md) only check fields. They cannot grant
access, look up a fact or write an event.

```mermaid
flowchart LR
  web["Web<br/>reviewed revision"] -->|requests a change| server["Server<br/>member or assistant"]
  web -.-> checks["Protocol<br/>target and command"]
  server -.-> changes["Memory<br/>access and writes"]
  changes -.-> checks
  checks -.-> events["Events<br/>text and references"]
```

## What it is responsible for

- Check the requested scope and fact identifiers.
- Check the reviewer's command ID and the revision number.
- Require an assistant to list any earlier facts used in a correction.
  Keep that field out of a member's request.

## Processes it handles

An edit includes the replacement text. A request to forget a fact names
only the command and the revision. Web checks [the reply](../receipts/README.md)
to tell whether cleanup has finished. [Saving a new fact](../save/README.md)
uses a separate command because there is no earlier revision.

## How to run or test it

Run at the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-memory-changes
nice -n 10 npx vitest run libs/protocol/memory/changes/test
```

Check the path before looking up the member's access to the scope.

```ts
import { memoryChangeTargetSchema } from '@opencrane/protocol-memory-changes/target';

const target = memoryChangeTargetSchema.parse({ scopeId: 'personal', memoryId: 'fact_1' });
```

## Where to read more

- [Request fields](README.robot.md) gives the exact command rules.
- [Source](src/README.md) maps each operation to its validator.
- [Tests](test/README.md) compare human and assistant requests.
