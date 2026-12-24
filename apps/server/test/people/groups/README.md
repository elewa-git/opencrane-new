# Group request tests

Check how an owner creates a group and how Server decides who may see
the membership and ownership records.

## What it is responsible for

Check that a retry saves one change. A slow request must refuse access
when the caller has been removed and still work if only a chat changed.

## Main files

- [Group requests](groups.test.ts) check creation, updates, permissions
  and repeated commands.
- [Group and ownership reads](group-ownership-reads.test.ts) exercise
  five routes while saved history or access changes.

## How it connects

The [member routes](../../../src/members/README.md) call the
[group operations](../../../../../libs/people/main/src/membership/groups/README.md).
The tests compare saved events in NATS with the membership records in
PostgreSQL and permission checks in OpenFGA.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/groups/`.
