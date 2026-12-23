# Memory access

## What this is

Check who may read or change saved facts in a silo.
A scope identifies a person, group or set of assistant notes.
The same person can have permission to read a fact and still be unable to forget it.

## Where it fits

This is the shared package for [Memory](../README.md).
[Server](../../../apps/server/src/memory/README.md) calls the
[access functions](src/access.ts) after identifying the requester.
They run in Server and use its connections. The package has no listener,
background job or database of its own.

```mermaid
flowchart LR
  server["Server"] -->|requester and scope| memory["Memory access"]
  server -->|reports the stage and outcome| operations["Memory operations"]
  operations -->|fixed reasons and timing| logs["Structured logs"]
  memory -->|checks membership| people["People"]
  memory -->|reads assistants and grants| log["Event Store"]
  log --> nats["NATS JetStream"]
  memory -->|checks permission| access["Permission"]
  access --> fga["OpenFGA"]
  memory -->|looks up possible owners| pg["PostgreSQL"]
```

## What it is responsible for

- Report failures and elapsed time for Memory reads and writes without logging
  the contents of a fact or the requester's identity.
- Match a scope id to its owner within the current silo.
- Check personal ownership, group membership and the active assistant's settings.
- Check saved grants and whether OpenFGA has applied them.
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

Run these commands from the repository root with the [test services](README.robot.md)
available.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory
nice -n 10 npm test -- apps/server/test/onboarding-memory-access.test.ts apps/server/test/memory.test.ts
```

## Where to read more

- [Source guide](src/README.md) lists the entry point and its input types.
- [Implementation guide](README.robot.md) explains time limits and permission checks.
- [People](../../people/README.md) owns membership. [Permission](../../authz/README.md)
  checks how grants apply to the requester.
