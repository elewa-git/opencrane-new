# Group request tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [People requests in Server](../README.md) › Group request tests

**Organising people into groups**

Owner requests a group → **Save membership and ownership** → Permitted members read the group

An owner can create a group to organise members, and only certain people may see its
membership and ownership records. These tests check creation, updates and reads, including
requests that are repeated or run slowly. A failure could mean that a retry saves a second
change, that a removed person still sees the group or that an unrelated chat change blocks a
valid read.

## What it is responsible for

Check that a retry saves one change. A slow request must refuse access
when the caller has been removed and still work if only a chat changed.

## Main files

- [Group requests](groups.test.ts) check creation, updates, permissions
  and repeated commands.
- [Group and ownership reads](group-ownership-reads.test.ts) exercise
  five routes while saved history or access changes.

## How it connects

The member routes call the group operations, and the tests compare saved events with
membership records and permission checks.

The [member routes](../../../src/members/README.md) call the
[group operations](../../../../../libs/people/main/src/membership/groups/README.md).
The tests compare saved events in NATS with the membership records in
PostgreSQL and permission checks in OpenFGA.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/groups/`.
