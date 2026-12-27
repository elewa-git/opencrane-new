# Memory access and saved facts

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Memory access and saved facts

**Checking access to saved facts**

Identify the requester → **Check rights to the collection** → Tell Server whether to continue

## What this is

Saved facts can belong to one person, a group or an assistant's notes. Before anyone reads
or changes them, this package finds the owner and checks what the requester may do. Someone
may be allowed to read a fact and still be unable to forget it.

## Where it fits

Server calls these checks after identifying a member or verifying an agent's signed request,
and uses the answer before reading text or preparing a change.

```mermaid
flowchart LR
  server["apps/server<br/>member and tool requests"] -.-> memory["libs/memory/main<br/>scope checks"]
  models["libs/models<br/>access history"] -.-> memory
  memory -.-> issuer["libs/memory/tools<br/>trusted issuer settings"]
  memory -.-> people["libs/people<br/>group membership"]
  memory -.-> authz["libs/authz<br/>applied grants"]
  memory -.-> log["libs/event-store<br/>saved events"]
  memory -->|looks up scope owners| pg["PostgreSQL<br/>group and assistant tables"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Are the required rights in place?"} -->|Yes| yesPath["Server continues with the request"]
  decision -->|No| noPath["Server refuses the request"]
```

- A person's own collection is checked first, using personal ownership.
- Group and assistant collections stay unavailable while the ownership tables are catching
  up.
- An inactive assistant cannot give anyone access to its notes.
- A group member needs both read and write grants to forget a fact, and the command handler
  still checks the fact before saving the change.
- Saved grants count only once the permission service has applied them.

<details>
<summary>Technical details</summary>

This is the shared package for [Memory](../README.md).
[Server](../../../apps/server/src/memory/README.md) calls the
[access functions](src/access.ts) after identifying the requester.
For an agent's tool request, Server first uses the [signature verifier](../tools/README.md)
to match the request to the signed turn. The verifier defines which issuer and
public keys Server must supply through the Memory settings.
[Models](../../models/main/README.md) checks access history before a call.
[Operation logs](../operations/README.md) measure that work without identifying the requester.
[Recorded facts](../recorded-facts/README.md) checks the revisions that
an assistant received for that turn.
Each caller supplies its own connections. The package runs no service or job.

</details>

## What it is responsible for

- Match a scope id to its owner within the current silo.
- Check personal ownership, group membership and the active assistant's settings.
- Check [saved grants](../../events/grants/README.md) and whether OpenFGA has applied them.
- Tell a caller which changes to watch while it prepares a write.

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

## How to run or test it

Run these commands from the repository root with the [test services](README.robot.md#tests)
available.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory
nice -n 10 npm test -- libs/memory/main/test/memory-history.test.ts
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
