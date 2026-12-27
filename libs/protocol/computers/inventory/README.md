# Computer inventory

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about computers](../README.md) › Computer inventory

**Using an assistant's computer**

Create an assistant → **Check its computer's status** → Request separate permission to view

## What this is

After creating an assistant, an owner may wonder whether its computer is ready. The computer
list shows each assistant, who owns it and when its status last changed. A new assistant can
appear before it has a computer, so the owner can see that it is still waiting.

## Where it fits

The server uses this format to answer owners and administrators, and the session picker uses
the same status names to explain whether a shared computer is ready.

This [Computers](../README.md) package defines the public reply. The
[Server route](../../../../apps/server/src/computers/routes.ts) checks the
reader's membership. [Projections](../../../projections/computers/src/computers.ts)
reads the list from PostgreSQL and selects the fields the reader may see.
The [session picker](../../../../apps/web/src/app/features/conversations/shared/README.md)
uses the same status names to explain whether a shared computer is ready.
The checks run in memory without opening a desktop or contacting the computer.

```mermaid
flowchart LR
  admin["Owner or admin"] -->|requests a list| server["Server<br/>access check"]
  server -->|reads public rows| views["Projections<br/>computer status"]
  server -.-> inventory["Protocol<br/>inventory reply"]
  views -.-> inventory
  picker["Web<br/>assistant choices"] -.-> inventory
```

### Business logic

```mermaid
flowchart TD
  decision{"Has a computer been assigned?"} -->|Yes| yesPath["Show its status"]
  decision -->|No| noPath["Show the assistant as waiting"]
```

- Owners and administrators can read the list for their organisation after the server checks
  their membership.
- An assistant without a computer still appears, with the computer identifier left empty.
- The time a status changed is kept separate from the time the server read the list.
- Internal identifiers, credentials and private recovery details are left out.
- Seeing a computer in the list gives no right to view its desktop, which needs separate
  permission.

## What it is responsible for

- Identify each assistant and the person or team that owns it.
- Allow a missing computer identifier while the assistant waits for a computer.
- Exclude internal identifiers, credentials and private recovery details.
- Distinguish when a status changed from when Server read the list.

## Processes it handles

An owner opens the list. A new assistant may still be waiting, while
another has a suspended computer. The list tells the owner when each
status changed. Viewing either desktop requires [separate permission](../viewing/README.md).

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-computers-inventory
nice -n 10 npx vitest run libs/protocol/computers/inventory/test
```

Even an empty inventory tells the reader when it was loaded.

```ts
import { computersResponseSchema } from '@opencrane/protocol-computers-inventory';

const list = computersResponseSchema.parse({ rows: [], loadedAt: '2026-10-01T00:27:03Z' });
```

## Where to read more

- [Reply fields](README.robot.md) lists accepted values and access rules.
- [Checks](src/README.md) and [examples](test/README.md) explain how to verify a reply.
- [Protocol](../../README.md) describes the related contracts.
