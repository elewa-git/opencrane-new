# Add-on list checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Tool projections](../../README.md) › [Add-on request lists](../README.md) › Add-on list checks

**Getting a tool for your organisation**

Save matching request IDs → **Replay requests and decisions** → Compare each member's list

Two installations can use the same request ID and member ID, so their records could be
confused. These checks confirm that each record stays in its own installation and members
see only their own requests. They also cover duplicates, the order of simultaneous requests
and incomplete tool choices.

## What it is responsible for

Check that names and decisions stay in their own installation and that a
member sees only their requests.

## Main files

[Request list tests](addon-requests.test.ts) replay a duplicate, check the
order of simultaneous requests and refuse an incomplete tool choice.

## How it connects

Maintainers run the cases against a temporary PostgreSQL database, while the route tests
also verify membership, decisions and replay.

The [database fixture](../../../database/test/database.ts) creates and removes a
PostgreSQL database. The [route tests](../../../../../apps/server/test/tools/access/addon-requests.test.ts)
also verify membership, decisions and replay.

## How to run or test it

Follow the [database test instructions](../README.md#how-to-run-or-test-it).
