# Memory access and saved facts

## What this is

Check who may read or change saved facts in a silo and which revisions are still usable.
A scope identifies a person, group or set of assistant notes.
The same person can have permission to read a fact and still be unable to forget it.

## Where it fits

This is the shared package for [Memory](../README.md).
[Server](../../../apps/server/src/memory/README.md) calls the
[access functions](src/access.ts) after identifying the requester.
For an agent's tool request, Server first asks this package to check
the gateway's signature and match the request to the signed turn.
Before a model call, [Models](../../models/main/README.md) checks the facts
supplied to the assistant. [Conversations](../../conversations/main/README.md)
rebuilds the list from the events saved for that turn. The nightly worker
checks the same revisions when it follows one fact back to another.
Each caller supplies its own connections. The package runs no service or job.

```mermaid
flowchart LR
  server["apps/server<br/>member and tool requests"] -.-> memory["libs/memory/main<br/>access and revisions"]
  models["libs/models<br/>loaded fact checks"] -.-> memory
  conversations["libs/conversations<br/>saved turn history"] -.-> memory
  memory -.-> people["libs/people<br/>group membership"]
  memory -.-> authz["libs/authz<br/>applied grants"]
  memory -.-> log["libs/event-store<br/>saved events"]
  memory -->|looks up scope owners| pg["PostgreSQL<br/>group and assistant tables"]
```

## What it is responsible for

- Report failures and elapsed time for Memory reads and writes without logging
  the contents of a fact or the requester's identity.
- Match a scope id to its owner within the current silo.
- Refuse a signed tool request if the body, thread, call or scope has changed.
- Check personal ownership, group membership and the active assistant's settings.
- Check [saved grants](../../events/grants/README.md) and whether OpenFGA has applied them.
- Tell a caller which changes to watch while it prepares a write.
- Follow the sources of a fact. A missing or withdrawn source can make a later
  fact unusable even when the later fact itself has not changed.

## Processes it handles

1. **A person opens Memory.** The reader checks the person's own scope first.
   For other scopes it checks that the group and assistant tables have caught
   up before looking for the owner. A delay leaves the read unavailable.
2. **A member opens assistant notes.** The package reads the assistant's
   saved settings and checks the owner and grants. An inactive assistant
   cannot give access to its notes.
3. **A member asks to forget a fact.** Server requests the rights for that
   scope. A group member needs both read and write grants to forget a fact.
   The command handler still checks the fact and saves the change.
4. **An assistant continues a turn.** Conversations rebuilds the facts recorded
   for the turn. Models checks those revisions again before using them.
   A saved list alone cannot authorise the next call.

## How to run or test it

Run these commands from the repository root with the [test services](README.robot.md#tests)
available.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory
nice -n 10 npm test -- libs/memory/main/test/memory-history.test.ts libs/models/main/test/memory-context.test.ts
nice -n 10 npm test -- apps/server/test/identity/welcome/onboarding-memory-access.test.ts apps/server/test/memory/{facts,changes,maintenance}
```

Use the signed-in member’s ID to find their personal scope. Deriving an ID
does not grant access. [Server](../../../apps/server/src/memory/routes.ts)
checks the rights before reading any text.

```ts
import { scopeAccess, scopeFor } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';

export function personalRights(options: MemoryOptions, memberId: string)
{
  const scope = scopeFor(options.silo, 'person', memberId);
  return scopeAccess(options, memberId, scope);
}
```

## Where to read more

- [Source guide](src/README.md) lists the entry point and its input types.
- [Implementation guide](README.robot.md) explains time limits and permission checks.
- [People](../../people/README.md) owns membership. [Permission](../../authz/README.md)
  checks how grants apply to the requester.
