# Memory changes

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Memory changes

**Changing a remembered fact**

Server checks the request and access → **Save, correct or hide the fact** → Return a receipt to check later

## What this is

A member might correct a fact and lose their connection before the reply arrives. This
package makes the change, records it and lets the next attempt find the original result. It
handles new facts, corrections and requests to forget.

## Where it fits

```mermaid
flowchart LR
  server["apps/server<br/>save, correct and forget"] -.-> changes["libs/memory/changes<br/>writes and recovery"]
  changes -.-> checks["libs/memory/change-access<br/>source and membership checks"]
  changes -.-> queue["libs/memory/write-admission<br/>queue and request checks"]
  changes -.-> recovery["libs/memory/command-recovery<br/>find the original attempt"]
  changes -.-> nightly["libs/memory/maintenance<br/>nightly settings receipt"]
  changes -.-> store["libs/event-store<br/>commands and receipts"]
  changes -->|checks saved facts| pg["PostgreSQL<br/>Memory read tables"]
```

### Business logic

- A correction or deletion requires current permission and the revision the requester saw,
  and an assistant cannot cite the target's earlier text as support.
- A private message cannot be a source in a shared scope, and a request over the event size
  limit fails before a key is created.
- Forgetting hides a fact straight away, while the receipt shows when cleanup has finished.
- A retry finds the original result only for the same person or assistant.

<details>
<summary>Technical details</summary>

[Server](../../../apps/server/src/memory/README.md) receives requests from
Web and from an assistant's tools. It checks the request and the member’s
[access to the scope](../main/README.md). A scope holds the facts for one
person, group or assistant. Server calls this package in the same process.

[Save checks](../../protocol/memory/save/README.md) cover new facts.
[Change checks](../../protocol/memory/changes/README.md) cover corrections
and requests to forget a fact. The service checks the member's
[current access](../../people/README.md) before reading the request body.

The [key library](../../projections/memory/key-custody/src/memory-keys.ts) measures how
much space a saved fact needs. A request over the event size limit fails
before this package creates a key.

[Ops](../../../apps/ops/README.md) runs the [cleanup job](../cleanup/README.md).
It checks the saved change and removes old keys. It records completion only
when the old revision can no longer appear in search.

The Event Store keeps the decision in NATS JetStream. A small file in the
private key directory tells Server which interrupted commands still need
checking. The saved events determine whether a change took effect.

</details>

## What it is responsible for

- Save a fact with a reference to its source. Keep its text encrypted and
  return a receipt the member can check later.
- Correct or hide a fact after checking who can change it and which revision
  they saw. A deletion hides the fact straight away. Its receipt shows when
  cleanup has finished.
- Reserve a place with [write admission](../write-admission/README.md) and
  release it when the command finishes.
- Ask [change access](../change-access/README.md) to check each source and
  confirm permission before correcting or hiding a fact.
- Save a fact on behalf of [the assistant’s tool](../tool-writes/README.md).
  Use the original turn and grants when confirming access to a change.
- Ask [command recovery](../command-recovery/README.md) for an earlier
  attempt from the same person or assistant after a lost reply.

## Processes it handles

**An assistant updates a fact.** Server supplies the turn and the signed
page from [Recall](../recall/README.md). The package checks that the target
is still current. The replacement cannot use its own earlier text as a
supporting fact.

**A member saves a fact from a chat.** [Change access](../change-access/README.md) asks
[History](../history/README.md) to open that message with the member's current
rights. A private message cannot serve as a source in a shared scope.

**A member retries a correction.** This package uses the command identifier to
look up the saved event. Another person cannot claim that receipt by choosing
the same identifier. A request from an assistant has a separate identity too.

## How to run or test it

Run from the repository root. The [write limit tests](../write-admission/test/memory-write-admission.test.ts)
use an in-process clock.
The wider [Server tests](../../../apps/server/README.md#how-to-run-or-test-it)
need local services.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-changes
nice -n 10 npx vitest run libs/memory/write-admission/test/memory-write-admission.test.ts
nice -n 10 npm test -- apps/server/test/memory/{facts,changes}
```

[Write admission](../write-admission/README.md#how-to-run-or-test-it) shows
how to reserve and release a place without saving a fact. At startup, Server
can check pending commands using its existing Memory settings.

```ts
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { reconcileCommands } from '@opencrane/memory-changes/recovery';

export async function recoverInterruptedWrites(options: MemoryOptions)
{
  await reconcileCommands(options);
}
```

## Where to read more

- [Memory](../README.md) connects scope access, history and changes.
- [Turn privacy](../turn-privacy/README.md) checks the effect of a change on an active turn.
- [Maintenance](../maintenance/README.md) owns nightly settings and preparation.
- [Source guide](src/README.md) identifies the check for each stage of a write.
- [Implementation guide](README.robot.md) gives the limits and recovery rules.
- [Server routes](../../../apps/server/src/memory/commands-routes.ts) check the session.
