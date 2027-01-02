# Event write receipts

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Event Store](../README.md) › Event write receipts

**Understanding the result of a write**

Send a change → **Read the write result** → Continue or look it up

## What this is

Imagine saving a change and losing the connection before the reply arrives. The change may
already be in the log, so sending it as a new request could record it twice. These receipts
give every result a clear name, so the caller knows when to look for the original.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is the matching event in the log?"} -->|Yes| yesPath["Treat it as saved"]
  decision -->|No| noPath["Decide if a retry is safe"]
```

- A confirmed conflict means another change came first, so the caller checks the facts
  again.
- When a reply is lost, the caller keeps the original command ID and looks for the matching
  event.
- The caller remains responsible for checking access and deciding whether another attempt is
  safe.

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
[recovery tests](../../../tests/integration/event-store/writes/test/append-outcomes.test.ts) and the
[receipt reference](README.robot.md).
