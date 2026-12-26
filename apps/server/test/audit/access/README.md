# Membership history

Check which membership and ownership changes an administrator may inspect
and how Server identifies the person who made each change.

## What it is responsible for

Keep a member’s private details out of the audit trail. An administrator
can inspect join, role and removal records after replay. A reader who
loses permission during a request must receive no private evidence.

## Main files

- [Membership changes](../../audit-membership.test.ts) verify the actor, the saved
  position and the page of records that the reader may see.

## How it connects

The tests call [Server’s audit routes](../../../src/audit/README.md) with
signed sessions. They replay membership records through local stores and check
what happens when the authorisation service cannot confirm access.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/audit-membership.test.ts
```
