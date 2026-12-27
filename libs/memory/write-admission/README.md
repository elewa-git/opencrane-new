# Admitting a Memory write

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Admitting a Memory write

**Saving or correcting a fact**

Member submits a change → **Reserve a place and check input** → Command saves the change

## What this is

Several people may save preferences at the same moment, and one person's repeated requests
should leave room for everyone else. This step reserves a place for each write and checks
its input once the caller has permission.

## Where it fits

Memory changes calls this package inside Server, then uses the reservation and validated
input to carry out the command.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is this member already writing here?"} -->|Yes| yesPath["Reply that it is busy"]
  decision -->|No| noPath["Reserve or wait for a place"]
```

- A member can hold one place per scope, so a duplicate request receives a busy response
  while the first keeps its place.
- The number of running and waiting writes is limited, and a freed place goes to the next
  eligible member.
- A timeout releases the reservation.
- A private request body is read only after the access check, and a malformed path gives the
  same refusal as an inaccessible fact.
- Each Server process has its own queue, so the database lock and conditional append protect
  changes that reach several Servers.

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
