# Profile index tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Connection projections](../../README.md) › [Personal connection profiles](../README.md) › Profile index tests

**Choosing a saved tool account**

Replay saved connections → **Compare the rebuilt list** → Trust the profile order

After a restart, a member should find their tool accounts in the same order as before. These
tests replay saved events and compare the resulting list. A failure could mean that profiles
have moved, appeared twice or crossed from one installation into another.

## What it is responsible for

Check the saved columns, duplicate events and the order after a rebuild.

## Main files

[connection-profiles.test.ts](connection-profiles.test.ts) supplies personal
records from two silos and records that must leave the table empty.

## How it connects

Developers run these tests against a fresh in-memory database, using records from two
installations and invalid records that must leave the table empty. No real account or
network connection is opened.

The [projection](../src/connection-profiles.ts) runs against the
[PGlite adapter](../../../database/src/pglite.ts) with a fresh in-memory database.
The test opens no account or network connection.

## How to run or test it

Run the [package test](../README.md#how-to-run-or-test-it).
