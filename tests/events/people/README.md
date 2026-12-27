# People and membership records

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Event registry tests](../README.md) › People and membership records

**Joining an organisation**

Accept an invitation → **Check the member's saved identity and choices** → Join a shared conversation

## What this is

A new member may choose a personal assistant, answer a survey and later join a shared
conversation. Each record must keep pointing to the same person, even after an organisation
restores older data. These tests check that the original choices and identities are
preserved.

## Where it fits

Developers compare the event parser with the direct checks for assistants, conversations and
grants, and a failure shows where a person or choice could be misread.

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

### Business logic

- Members can join with or without a personal assistant, and the original choice must be
  kept.
- Survey answers are recorded under the member's own identity, with checks on who may save
  each step.
- New groups must meet current limits, while earlier group records remain acceptable to
  readers.
- New identifiers follow stricter rules, and older grant references stay readable.
- The examples run in memory and create no user accounts.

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
