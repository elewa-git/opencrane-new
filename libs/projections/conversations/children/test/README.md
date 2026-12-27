# Side conversation index tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Conversation projections](../../README.md) › [Unfinished side conversations](../README.md) › Side conversation index tests

**Starting a side conversation**

Save requests and failures → **Replay old and repeated changes** → Check the right request changed

An old retry or activation must never disturb a request that still needs attention. These
tests check that every saved change affects only the request it belongs to. A failure could
mean that an unfinished side conversation is lost or that recovery follows the wrong record.

## What it is responsible for

Check that each saved change affects only the intended request.

## Main files

[Child request tests](child-requests.test.ts) replay failures and retries,
reopen the database and check the stored identifiers and event positions.

## How it connects

Developers run the tests against a temporary PostgreSQL database, reopening it to check
stored identifiers and positions. Separate server tests cover the decisions made after those
rows are read.

The [database fixture](../../../database/test/database.ts) creates and drops a
PostgreSQL database. The [Server recovery cases](../../../../../apps/server/test/conversations/children/recovery/README.md)
also check the decisions made after reading these rows.

<details>
<summary>Technical details</summary>

A stale retry or activation must leave the original request available for recovery.

</details>

## How to run or test it

Follow the [database test instructions](../README.md#how-to-run-or-test-it).
