# Permission to change Memory

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Permission to change Memory

**Changing a remembered fact**

Person or assistant requests a change → **Confirm source and permission** → Save the change or report refusal

## What this is

Someone can lose access to a group between opening a fact and asking to correct it. These
checks confirm that a person or assistant may still use a source or change a fact. They also
separate a real loss of access from a read that was interrupted.

## Where it fits

[Memory changes](../changes/README.md) calls this library inside
[Server](../../../apps/server/src/memory/README.md). Before saving a new fact,
the command checks the source. When correcting or hiding one, it confirms
who can still change it. The command owns the write and any retry.

```mermaid
flowchart LR
  changes["libs/memory/changes<br/>write commands"] -.-> access["libs/memory/change-access<br/>permission checks"]
  access -.-> people["libs/people/main<br/>current membership"]
  access -.-> authz["libs/authz/main<br/>permission changes"]
  access -.-> history["libs/memory/history<br/>source messages"]
  access -.-> chats["libs/conversations/main<br/>chat refusals"]
  access -.-> main["libs/memory/main<br/>scope access"]
  access -.-> kinds["Protocol<br/>Memory scope kinds"]
```

[People](../../people/README.md) checks membership against the saved
events in NATS JetStream. [Memory history](../history/README.md) checks the
message and current conversation rights. This library has no listener,
database or background job of its own.

### Business logic

- Once a loss of access is confirmed, the caller still receives that refusal even if a later
  check fails.

## What it is responsible for

- Match a member’s statement to the requester and the command being saved.
- Allow a chat message as a source only for personal facts and only while
  the requester can open it.
- Recheck an assistant’s authority for the same turn within the original
  deadline. Keep a confirmed removal visible even if a later check fails.

## Processes it handles

**A member saves a preference.** The member cites a message they can open.
History confirms that message is still available. The command can continue
with its own checks before saving the fact.

**An assistant corrects a fact.** A member loses access while the assistant
is waiting for confirmation. The command receives the refusal and leaves
the fact unchanged. A failed connection alone cannot prove a removal.

## How to run or test it

Run the [denial tests](test/change-authority.test.ts) locally. No services
are needed for these examples.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-change-access
nice -n 10 npx vitest run libs/memory/change-access/test
```

A caller can identify a confirmed refusal before deciding how to report
a failed check.

```ts
import assert from 'node:assert/strict';
import { MemoryRefused } from '@opencrane/memory';
import { changeRefused } from '@opencrane/memory-change-access/change-authority';

assert.equal(changeRefused(new MemoryRefused()), true);
assert.equal(changeRefused(new Error('Read interrupted')), false);
```

## Where to read more

- [Memory](../README.md) explains where the permission checks run.
- [Memory in the domain map](../../../docs/architecture/areas.md#memory) links these checks to the other packages.
- [Source and permission contracts](README.robot.md) describe the checks in order.
- [Implementation](src/README.md) and [tests](test/README.md) show the checks and examples.
