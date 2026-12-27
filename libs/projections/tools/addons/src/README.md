# Reading and replaying add-on requests

Keep a member's request visible while they wait for a decision.

## What it is responsible for

Store a request once and attach the saved administrator reply to that row.

## Main files

[Add-on requests](addon-requests.ts) exports the worker's updates and
the reader for an individual member or the organisation's queue.

## How it connects

The [runner](../../../main/src/runner.ts) supplies the database transaction.
The [Server routes](../../../../../apps/server/src/integrations/requests/README.md)
check access before sending the rows to the caller.

## How to run or test it

Run the [PostgreSQL cases](../README.md#how-to-run-or-test-it).
