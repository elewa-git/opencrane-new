# Event write receipts

## What this is

Name the results of a conditional write to the event log.
If a reply goes missing, the original command might already be saved.
Callers need to know when to look it up.

## Where it fits

The [Event Store](../README.md) checks whether the history still matches
the caller's decision. The [JetStream adapter](../main/src/jetstream.ts)
writes the event. This package gives the adapter and its callers the same
vocabulary without opening a connection to NATS.

```mermaid
flowchart LR
  writer["Command handler"] -->|requests a write| store["Event Store"]
  store -->|checks the position and appends| log["NATS JetStream"]
  store -.-> receipts["Event write receipts"]
  writer -.-> receipts
```

## What it is responsible for

Describe which results confirm a write, why the store may refuse an event
and what a retry discovered. The caller keeps responsibility for checking
access and deciding whether a new attempt is safe.

## Processes it handles

If two members act on the same facts, a confirmed conflict tells the second
caller to check the facts again. If the reply was lost, the caller keeps the
original command ID. Finding the matching event confirms success without
writing it a second time.

## How to run or test it

Run from the repository root. The receipt tests need no running services.

```sh
nice -n 10 npm run typecheck -w @opencrane/event-store-receipts
nice -n 10 npx vitest run libs/event-store/receipts/test
```

Use the public status to recognise a saved event.

```ts
import { AppendStatus } from '@opencrane/event-store-receipts';

const saved = result.status === AppendStatus.Appended;
```

## Where to read more

See the [write contract](../main/src/contract.ts), the
[recovery tests](../main/test/append-outcomes.test.ts) and the
[receipt reference](README.robot.md).
