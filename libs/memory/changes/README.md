# Memory changes

## What this is

Save, correct and hide facts. Recover the result when a reply gets lost.
If the connection drops after a member corrects a fact, the next request
must be able to find the original result. This package checks who may
make the change and records it in the event log.

## Where it fits

[Server](../../../apps/server/src/memory/README.md) receives requests from
Web and from an assistant's tools. It checks the request and the member’s
[access to the scope](../main/README.md). A scope holds the facts for one
person, group or assistant. Server calls this package in the same process.

[Save checks](../../protocol/memory/save/README.md) cover new facts.
[Change checks](../../protocol/memory/changes/README.md) cover corrections
and requests to forget a fact. The service checks the member's
[current access](../../people/README.md) before reading the request body.

[Ops](../../../apps/ops/README.md) also runs the [cleanup job](src/cleanup/README.md).
It checks the saved change and removes old keys. It records completion only
when the old revision can no longer appear in search.

The Event Store keeps the decision in NATS JetStream. A small file in the
private key directory tells Server which interrupted commands still need
checking. The saved events determine whether a change took effect.

```mermaid
flowchart LR
  server["apps/server<br/>requests and nightly preparation"] -.-> changes["libs/memory/changes<br/>writes and recovery"]
  changes -.-> checks["libs/memory/change-access<br/>source and membership checks"]
  changes -.-> recall["libs/memory/recall<br/>facts already delivered"]
  changes -.-> recovery["libs/memory/command-recovery<br/>find the original attempt"]
  ops["apps/ops<br/>cleanup jobs"] -.-> changes
  changes -.-> store["libs/event-store<br/>commands and receipts"]
  changes -->|checks cleanup and nightly choices| pg["PostgreSQL<br/>Memory read tables"]
```

## What it is responsible for

- Save a fact with a reference to its source. Keep its text encrypted and
  return a receipt the member can check later.
- Correct or hide a fact after checking who can change it and which revision
  they saw. A deletion hides the fact straight away. Its receipt shows when
  cleanup has finished.
- Save a scope’s nightly maintenance settings and show the choices already
  recorded for it. Server supplies the clock and handles the request.
- [Prepare one night](src/maintenance/README.md) against the original settings
  and selected facts. Ask Models to set a 100-cent spending limit once.
  Setting the limit does not start work or charge the member.
- Share write capacity across members and prevent overlapping writes by one
  member to the same scope.
- Ask [change access](../change-access/README.md) to check each source and
  confirm permission before correcting or hiding a fact.
- Check the facts the assistant received and confirm membership again after
  saving a change. Withhold the receipt if the turn ended during the write.
- Ask [command recovery](../command-recovery/README.md) for an earlier
  attempt from the same person or assistant after a lost reply.
- Check later changes to facts used by a private turn. Ask Recall to verify
  any change that could affect what the assistant already saw.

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

**A member checks nightly work.** The [settings reader](src/maintenance/README.md)
shows the assistant and payer they chose. A saved allowance tells the reader
how much could be spent. It does not show what was charged.

## How to run or test it

Run from the repository root. The [write limit tests](../../../apps/server/test/memory/requests/memory-write-admission.test.ts)
use an in-process clock.
The wider [Server tests](../../../apps/server/README.md#how-to-run-or-test-it)
need local services.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-changes
nice -n 10 npx vitest run apps/server/test/memory/requests/memory-write-admission.test.ts
nice -n 10 npm test -- apps/server/test/memory/{facts,changes,maintenance}
```

The same member cannot reserve two writes to one scope at once.
This example exercises the queue without saving a fact. Release the place
even if the check fails. The [save command](src/commands.ts) already manages
its own place.

```ts
import { rejects } from 'node:assert/strict';
import { acquireMemoryWrite, MemoryBusy } from '@opencrane/memory-changes';

const release = await acquireMemoryWrite('demo', 'jo', 'personal');
try
{
  await rejects(acquireMemoryWrite('demo', 'jo', 'personal'), MemoryBusy);
}
finally
{
  release();
}
```

## Where to read more

- [Memory](../README.md) connects scope access, history and changes.
- [Source guide](src/README.md) identifies the check for each stage of a write.
- [Implementation guide](README.robot.md) gives the limits and recovery rules.
- [Server routes](../../../apps/server/src/memory/commands-routes.ts) check the session.
