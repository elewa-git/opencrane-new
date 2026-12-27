# Private facts after delivery

## What this is

Prevent a turn from using or publishing facts after access ends.
A turn can continue after the person changes a fact or loses a grant.
Check the saved reason before stopping the turn or withholding its reply.

## Where it fits

[Server](../../../apps/server/src/memory/turns/README.md) asks this part of
[Memory](../README.md) whether an assistant can still use the facts it
received. [Conversations](../../conversations/main/README.md) supplies
the original turn. [Models](../../models/main/README.md) checks the grants
used to deliver those facts. Server owns the polling interval and the
connection to the Computer.

```mermaid
flowchart LR
  server["apps/server<br/>live turn and reports"] -.-> privacy["libs/memory/turn-privacy<br/>withdrawal and reports"]
  privacy -.-> chat["libs/conversations<br/>saved turn"]
  privacy -.-> models["libs/models<br/>current grants"]
  privacy -.-> people["libs/people<br/>membership"]
  privacy -.-> events["libs/events/memory/context<br/>checked private input"]
  privacy -.-> facts["libs/memory/recorded-facts<br/>loaded revisions"]
  privacy -.-> store["libs/event-store<br/>withdrawal records"]
```

## What it is responsible for

- Check changed facts, expiry and loss of access against the original turn.
- Record a confirmed withdrawal once and recognise the receipt after a lost reply.
- Match the saved withdrawal to the turn before Server sends Stop.
- Prevent shared or routine work from publishing personal Memory in a report.

## Processes it handles

1. **A member corrects a fact.** Server checks which revisions the assistant
   received. A correction to a loaded revision can withdraw it from that turn.
   A correction to an unrelated fact leaves the turn alone.
2. **A grant changes.** The reader checks saved membership and permission.
   A delay in applying a grant cannot establish that access has ended.
3. **A report arrives.** The saved session determines whether the output may
   be kept. A report cannot choose its own privacy rules.

## How to run or test it

Start the [Server test services](../../../apps/server/README.robot.md#test-dependencies)
and run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-turn-privacy
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/requests/memory-invalidation.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/reports
```

Create one watcher for each turn. Server passes it the latest recorded facts on each poll.

```ts
import type { EventStore } from '@opencrane/event-store/jetstream';
import { memoryChanges } from '@opencrane/memory-turn-privacy/watch-revisions';

function watchTurn(store: EventStore, silo: string)
{
  const options = { store, silo };
  return memoryChanges(options);
}
```

## Where to read more

- [Source guide](src/README.md) covers the watcher, report check and Stop check.
- [Implementation guide](README.robot.md) describes the read limits and withdrawal receipt.
- [Initial delivery](../initial-delivery/README.md) records the input used at the start.
- [Recall](../recall/README.md) records later pages supplied to the same turn.
