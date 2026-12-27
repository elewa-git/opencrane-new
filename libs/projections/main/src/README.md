# Read table implementation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Projections](../README.md) › Read table implementation

**Showing saved activity**

Read a saved change → **Update the matching table** → Answer a screen's query

A screen should be able to show a conversation or change history without rereading
everything that ever happened. This code applies saved changes in order and keeps the
results ready to query. It also tracks progress and supports rebuilding.

## What it is responsible for

Apply saved changes in order, track progress and define the database operations projections use.
Build, read and rebuild the Routine tables.

## Main files

- [`runner.ts`](runner.ts) reads events and advances each projection.
  [Handler recording](../../../observability/handlers/README.md) measures individual attempts.
- [`db.ts`](db.ts) defines the database operations available to projections.
- [`routines.ts`](routines.ts) builds the Routine tables and reads them in original event order.
- [`routine-rebuild.ts`](routine-rebuild.ts) rebuilds the Routine tables from saved events.
- [`provider-routine-presence.ts`](provider-routine-presence.ts) checks whether a silo has any routines.

Workers pass the runner projections from other packages, such as
[members](../../people/members/README.md) and [conversations](../../conversations/feed/README.md).
The [database package](../../database/README.md) connects to PostgreSQL, and the
[rebuild package](../../rebuild/README.md) replaces live tables after a replay.

## How it connects

The event store supplies the original records, and the server decides whether a caller may
read the resulting rows.

The [event store](../../../event-store/README.md) owns the original records. The
[server](../../../../apps/server/README.md) decides whether a caller may read a result.

See the [projections guide](../README.md) for the wider context.

### Business logic

- Each saved change is applied in order, with progress recorded as the tables advance.
- A failed update keeps the last saved position, so the worker can try again.
- A missing event stops progress, which prevents a change from being skipped.
- Routine readers and workers stay stopped until the entire rebuild has committed.

<details>
<summary>Technical details</summary>

The server can answer a query without replaying the entire event log on every request. A projection
turns saved changes into a table that the server can read.

</details>

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/projections/main
```
