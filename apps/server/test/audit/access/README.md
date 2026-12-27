# Membership history

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Audit history](../README.md) › Membership history

**Checking the organisation's audit history**

Change a member's access → **Test the membership record** → Check who may read it

When someone joins, changes role or is removed, an administrator should be able to see who
made the change. These tests check those records after the history is replayed. A failure
could name the wrong person or expose private details to a reader who has lost access.

## What it is responsible for

Keep a member’s private details out of the audit trail. An administrator
can inspect join, role and removal records after replay. A reader who
loses permission during a request must receive no private evidence.

## Main files

- [Membership changes](audit-membership.test.ts) verify the actor, the saved
  position and the page of records that the reader may see.

## How it connects

The tests call the audit requests with signed sessions, including cases where access cannot
be confirmed.

The tests call [Server’s audit routes](../../../src/audit/README.md) with
signed sessions. They replay membership records through local stores and check
what happens when the authorisation service cannot confirm access.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/audit/access
```
