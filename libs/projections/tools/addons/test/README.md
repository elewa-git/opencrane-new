# Add-on list checks

Different installations can use the same request ID and member ID.

## What it is responsible for

Check that names and decisions stay in their own installation and that a
member sees only their requests.

## Main files

[Request list tests](addon-requests.test.ts) replay a duplicate, check the
order of simultaneous requests and refuse an incomplete tool choice.

## How it connects

The [database fixture](../../../main/test/database.ts) creates and removes a
PostgreSQL database. The [route tests](../../../../../apps/server/test/tools/access/addon-requests.test.ts)
also verify membership, decisions and replay.

## How to run or test it

Follow the [database test instructions](../README.md#how-to-run-or-test-it).
