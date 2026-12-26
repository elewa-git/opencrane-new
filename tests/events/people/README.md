# People and membership records

## What this is

Check that membership, survey answers and group records refer to the right people.
When a member joins, the registry must preserve the original choice of assistant.
When an organisation restores older records, the same member must still be identifiable.

## Where it fits

These [shared tests](../README.md) compare the [event parser](../../../libs/events/main/src/parse.ts)
with the direct checks used for [assistant records](../../../libs/events/agents/main/README.md),
[conversations](../../../libs/events/conversations/main/README.md) and
[grants](../../../libs/events/grants/README.md).

```mermaid
flowchart LR
  suite["People tests"] -.-> parser["Event parser"]
  suite -.-> assistant["Assistant records"]
  suite -.-> group["Conversation groups"]
  suite -.-> grants["Saved grants"]
  suite -.-> survey["Survey answers"]
  suite -.-> ids["Record identifiers"]
```

## What it is responsible for

- Check who may save a survey step and which personal choices an invitation can carry.
- Compare new group limits with earlier group records that a reader must still accept.
- Keep older grant references readable while checking new IDs against stricter rules.

## Processes it handles

A member joins with or without a personal assistant. Their answers are recorded under
their own identity. A shared conversation can later name its initial members and
assistant. Each example checks the saved fields in memory. No user accounts are created.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/test-events-people
nice -n 10 npx vitest run --maxWorkers=1 tests/events/people/test
```

## Where to read more

- [Examples](test/README.md) shows where each case lives.
- [Contract details](README.robot.md) distinguishes new records from earlier formats.
- [Membership events](../../../libs/events/people/membership/README.md) describes joining an organisation.
