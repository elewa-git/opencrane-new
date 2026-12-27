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
Each library here has one part of the work.

- The [main package](main/README.md) saves and reads events through NATS JetStream,
  which keeps the authoritative log.
- [Event writing](commands/README.md) prepares events and makes checked writes.
- [Single event reads](reads/positions/README.md) returns one known or first event.
- [History summaries](reads/summary/README.md) adds new events to a summary of current facts.
- [NATS connection](nats/connection/README.md) helps callers connect to NATS.
- [NATS identity](nats/identity/README.md) chooses NATS identities and checks public keys.
- The [receipts package](receipts/README.md) names the possible results of a write.

[Events](../events/README.md) defines the records. The caller decides whether the
person may make the change.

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
  store -.->|includes| commands["Event writing"]
  store -.->|includes| reads["Single event reads<br/>and history summaries"]
  store -.->|includes| access["NATS connections<br/>and identities"]
  store -.->|includes| receipts["Write receipts"]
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

Run from the repository root. The [write outcome tests](../../tests/integration/event-store/writes/test/append-outcomes.test.ts)
start a local NATS server. Install its binary first with [`sh scripts/fetch-nats.sh`](../../scripts/fetch-nats.sh).

```sh
nice -n 10 npm run typecheck -w @opencrane/event-store
nice -n 10 npx vitest run tests/integration/event-store/writes/test/append-outcomes.test.ts
```

Unit tests sit next to their code. Integration tests cover [clusters](../../tests/integration/event-store/cluster/README.md),
[recovery](../../tests/integration/event-store/recovery/README.md) and [writes](../../tests/integration/event-store/writes/README.md).
They use the [broker](../../tests/fixtures/nats-broker/README.md),
[network](../../tests/fixtures/nats-network/README.md) and
[cluster](../../tests/fixtures/nats-cluster/README.md) fixtures, which are for tests only.
Run the tests for the whole domain with this command.

```sh
nice -n 10 npx vitest run libs/event-store tests/integration/event-store tests/fixtures/nats-broker tests/fixtures/nats-network tests/fixtures/nats-cluster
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
