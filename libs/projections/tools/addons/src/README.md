# Reading and replaying add-on requests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Tool projections](../../README.md) › [Add-on request lists](../README.md) › Reading and replaying add-on requests

**Getting a tool for your organisation**

Send a request → **Save it with any reply** → Show it to the right person

Waiting for a decision is easier when the request stays visible. Each request is stored
once, and the administrator's reply is added to the same row when it arrives. Members and
administrators can then read the same saved answer.

## What it is responsible for

Store a request once and attach the saved administrator reply to that row.

## Main files

[Add-on requests](addon-requests.ts) exports the worker's updates and
the reader for an individual member or the organisation's queue.

## How it connects

A runner supplies the database transaction for the worker's updates, and the Server routes
check access before sending rows to the caller.

The [runner](../../../main/src/runner.ts) supplies the database transaction.
The [Server routes](../../../../../apps/server/src/integrations/requests/README.md)
check access before sending the rows to the caller.

### Business logic

- The reader can return one member's requests or the organisation's whole queue.

## How to run or test it

Run the [PostgreSQL cases](../README.md#how-to-run-or-test-it).
