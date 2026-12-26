# Admitting a Memory write

## What this is

Reserve space for a Memory write and check its input when the caller has permission.
A member can save a preference while other people are working. Someone
sending repeated requests must leave room for others.

## Where it fits

[Memory changes](../changes/README.md) calls this package inside
[Server](../../../apps/server/src/memory/README.md). Every command in the
same process shares one queue. [Memory](../README.md) checks access before
the command asks for a private request body.

```mermaid
flowchart LR
  server["apps/server<br/>requests and replies"] -.-> changes["libs/memory/changes<br/>write commands"]
  changes -.-> admission["libs/memory/write-admission<br/>queue and request checks"]
  server -.->|recognises a busy queue| admission
  admission -.-> memory["libs/memory/main<br/>refusal"]
  admission -.-> protocol["Protocol<br/>Memory change target"]
```

The queue holds no facts and starts no service. Separate Server processes
have their own queues. The command’s database lock and conditional event
append still protect a change that reaches more than one Server.

## What it is responsible for

- Limit how many writes can run or wait in this process. Hold at most one
  place for a member writing in the same scope.
- Release the reservation after a timeout. Give the next eligible member
  a place when one becomes free.
- Apply the same input checks to a direct value from an assistant and a
  request body that Server reads only when authorised.

## Processes it handles

**A member submits the same write twice.** The second request finds the
reservation and receives a busy response. The first command keeps its place.

**A member corrects a fact.** The command checks the path before requesting
the private text. After the access check it receives the validated input.
A malformed path raises the same refusal as an inaccessible fact.

## How to run or test it

Run from the repository root. The tests use a controlled clock and local
input examples.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-write-admission
nice -n 10 npx vitest run libs/memory/write-admission/test
```

The same member cannot reserve two writes to one scope at once.
This example exercises the queue without saving a fact. Release the place
even if the check fails. The [save command](../changes/src/commands.ts) already manages
its own place.

```ts
import { rejects } from 'node:assert/strict';
import { acquireMemoryWrite, MemoryBusy } from '@opencrane/memory-write-admission/admission';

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

- [Queue and input contracts](README.robot.md) give the limits and refusal types.
- [Implementation](src/README.md) and [tests](test/README.md) explain the two input paths.
- [Contention tests](../../../apps/server/test/memory/changes/contention.test.ts) use the running service.
