# Event Store

[OpenCrane](../../README.md) › [Libraries](../README.md) › Event Store

**Saving a change reliably**

Caller checks permission → **Try to save in order** → Report the outcome

## What this is

A connection can drop just after someone sends a message, leaving them unsure whether it was
saved. This step keeps an ordered history that can be checked for the answer. That history
can confirm a saved message even when the chat list has yet to catch up.

## Where it fits

Server and Ops save and read changes here, and workers use the ordered records to rebuild
the tables people browse.

Event Store belongs to the [Record domain](../../docs/architecture/areas.md#record).
The [main package](main/README.md) connects the calling process to NATS JetStream,
which keeps the authoritative log. [Events](../events/README.md) defines the
records. The [receipts package](receipts/README.md) names the possible
results of a write. The caller decides whether the person may make the change.

[Server](../../apps/server/src/main.ts) accepts requests and [Ops](../../apps/ops/src/worker.ts)
runs background work. Both use Event Store. Workers can rebuild PostgreSQL
tables by reading the saved events through [Projections](../projections/README.md).

```mermaid
flowchart LR
  server["apps/server<br/>member requests"] -.-> store["libs/event-store<br/>ordered event history"]
  ops["apps/ops<br/>background workers"] -.-> store
  ops -.-> views["libs/projections<br/>read table updates"]
  views -.-> store
  views -->|rebuilds tables| db["PostgreSQL<br/>read tables"]
  store -.-> receipts["Write receipts"]
  store -.-> events["libs/events<br/>record checks"]
  store -->|saves and reads changes| nats["NATS JetStream<br/>event log"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the history match the checked position?"} -->|Yes| yesPath["Try to save the change"]
  decision -->|No| noPath["Report a conflict"]
```

- A change is saved only if the history still matches the position the caller checked, and
  otherwise the caller gets a conflict and reloads the facts.
- A write can succeed, conflict, be refused or remain uncertain, and an uncertain result
  must never be assumed to have failed.
- Repeating a command with its original identifier can recover the earlier result after a
  lost reply.
- A restarted worker resumes after its last confirmed position while members continue
  sending messages.
- The caller remains responsible for deciding whether the person may make the change.

## What it is responsible for

- Save a change only if the history still matches the position the caller checked.
- Report whether a write succeeded, conflicted, was refused or remains uncertain.
- Find a previous result when the caller repeats a command after a lost reply.
- Supply ordered records so a worker can catch up or rebuild a table.

## Processes it handles

1. **Two changes arrive together.** The first changes the saved position.
   A second write that expected the old position gets a conflict. The caller
   reloads the facts and checks whether the change still makes sense.
2. **A reply goes missing.** The caller keeps the original command ID.
   If the event was saved, a matching retry can recover its position. Until a
   result is confirmed, the caller cannot assume the change failed.
3. **A worker restarts.** It resumes reading after its last confirmed position.
   It can catch up while members continue to send messages.

## How to run or test it

Run from the repository root. The [write outcome tests](main/test/append-outcomes.test.ts)
start a local NATS server. Install its binary first with [`sh scripts/fetch-nats.sh`](../../scripts/fetch-nats.sh).

```sh
nice -n 10 npm run typecheck -w @opencrane/event-store
nice -n 10 npx vitest run libs/event-store/main/test/append-outcomes.test.ts
```

Find the NATS name of a conversation stream without connecting to the server.
The result is `ev.conversation.planning`.

```ts
import { wireSubject } from '@opencrane/event-store/contract';

const subject = wireSubject('conversation-planning');
```

## Where to read more

- [Why JetStream keeps the event log](../../docs/adr/0001-event-store-nats-jetstream.md) explains the storage choice.
- [Package contracts](main/README.robot.md) cover time limits and recovery.
- The [background jobs guide](../handlers/README.md) explains what happens after a change is saved.
