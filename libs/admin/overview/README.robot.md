# Organisation overview paging

Read the [package guide](README.md) first.
Import `buildOverview` from `@opencrane/admin-overview`.
Import `OverviewRow` and `OverviewSource` from `@opencrane/admin-overview/types`.
They use the [organisation reply fields](../../protocol/organisation/overview/README.robot.md)
alongside the private record references and checkpoints needed for paging.

## Source data

[Server](../../../apps/server/src/overview/README.robot.md) supplies an array of
sources with their check times, status, checkpoints and task rows. It controls
the database queries, time limits and permission checks.
A page is clear only when every source is current and the full list is empty.

## Ordering

Choose the highest priority row for each `sourceId` across all sources.
Order by `unknown`, `needs_input`, `failure` and `ready`, then by ascending
event time, source and ID. A missing event time sorts like an empty string.

## Cursor

Require an integer page size from 1 to 50. The default is 20.
The next cursor is null on the final page. Otherwise it is a base64url
encoding of a JSON array holding the result fingerprint, priority, event time,
source and ID of the final displayed row.

The [digest helper](../../events/digest/src/digest.ts) hashes two consecutive JSON
values with no separator. The first lists source names, status values and checkpoints.
The second lists the ordered row keys. A later check time alone leaves the cursor valid.
An invalid cursor or a changed result produces `Invalid overview cursor`.
Server matches `invalidOverviewCursor` and maps that error to HTTP 400. A cursor never gives access to a page.

[Cursor examples](test/rows.test.ts) pin an existing encoded page and a changed checkpoint.
[Server examples](../../../apps/server/test/administration/org-overview.test.ts) check partial
results, ordering, limits and changes between reads.
