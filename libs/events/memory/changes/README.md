# Memory change events

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Memory event checks](../README.md) › Memory change events

**Updating or forgetting saved facts**

Record correction or forget request → **Recognise the shared event name** → Worker removes keys and saves receipt

## What this is

When someone corrects a saved fact or asks OpenCrane to forget it, hiding the entry happens
separately from erasing old storage keys. This package defines the fixed event names for
writes, corrections, forget requests and cleanup receipts, plus the reasons a fact changed.
Holding only constants, it opens no connections, starts no workers and grants no access.

## Where it fits

The [Memory event checks](../README.md) share these names with the worker.
[Events](../../main/README.md) checks the saved record on replay.
The [cleanup worker](../../../memory/cleanup/README.md) runs in Ops
and checks the saved correction or removal before deleting old keys.
Both use these names to recognise the record in the scope's event history.

```mermaid
flowchart LR
  events["Event registry"] -.-> names["Memory change names"]
  jobs["Handler subscriptions"] -.-> names
  worker["Memory cleanup in Ops"] -.-> names
```

### Business logic

- Event names stay the same across writes, retries and replays, while separate Memory checks
  cover each record's data and author.
- A forget request hides a fact, but only a later cleanup receipt shows whether the worker
  finished removing the old content.
- A correction must state why the fact changed, such as a member's edit, a merge, a
  contradiction or an expiry.

## What it is responsible for

Keep each name stable across a write, a retry and a replay. The
[Memory schemas](../../main/src/memory.ts) check the payload and author.
A correction also records why the fact changed. This package owns the reasons
used for a member’s edit, a merge, a contradiction and an expiry.
The names alone grant no access to a fact.

## Processes it handles

The dispatcher sees the saved correction or removal and schedules cleanup.
The worker checks the event history before saving a receipt. This package
contains only constants. It opens no connections and starts no processes.

## How to run or test it

Run the checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-memory-changes
nice -n 10 npm run check:events
nice -n 10 npx vitest run --maxWorkers=1 tests/events/memory/test/memory-cleanup.test.ts
```

Compare the saved name after reading an event.

```ts
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';

const type = 'memory.cleanup_recorded';
const isReceipt = type === MemoryChangeEventType.CleanupRecorded;
```

## Where to read more

- [Source guide](src/README.md) lists the event names and who uses them.
- [Wire values](README.robot.md) lists the four saved identifiers.
- [Event catalogue](../../../../docs/architecture/events.md) describes the reactions.
