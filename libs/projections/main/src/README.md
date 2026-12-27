# Read table implementation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Projections](../README.md) › Read table implementation

**Showing saved activity**

Read a saved change → **Update the matching table** → Answer a screen's query

A screen should be able to show a conversation or change history without rereading
everything that ever happened. This code applies saved changes in order and keeps the
results ready to query. It also tracks progress and supports rebuilding.

## What it is responsible for

Apply saved changes in order, track progress and rebuild views of conversations, computers and
change history.

## Main files

- [Tool policy](../../tools/policy/src/tool-policy.ts) uses the [Memory installation review](../../memory/installation/README.md) while replaying the saved tool list.
- [Catalogue columns](../../tools/catalogue/src/mcp-catalogue.types.ts)
  describe the rows [PostgreSQL](../../database/src/pg.ts) returns
  to the [tool register](../../tools/register/src/mcp-catalogue.ts). It maps each event to the saved
  lifecycle and checks policy and discovery results before choosing a status.
  [Catalogue labels](../../tools/catalogue/README.md) describe the source and outcome.
- [Budgets](../../budgets/README.md) prepares spending tables and compares replayed rows.
- [`memory-keys.ts`](../../memory/key-custody/src/memory-keys.ts) checks the storage size and manages the key for each revision.
- [`memory.ts`](../../memory/facts/src/memory.ts) indexes words and records the facts behind each revision.
- [`runner.ts`](runner.ts) reads events and advances each projection.
  [Handler recording](../../../observability/handlers/README.md) measures individual attempts.
- [`model-access.ts`](../../models/access/src/model-access.ts) lists possible recipients for grants and spending limits.
- [`db.ts`](db.ts) defines the database operations available to projections.
- [`pg.ts`](../../database/src/pg.ts) connects to PostgreSQL.
- [`conversations.ts`](../../conversations/feed/src/conversations.ts) builds the conversation view.
- [`decision-conversation-index.ts`](../../conversations/decisions/src/decision-conversation-index.ts) finds saved facts for call checks.
- [`audit.ts`](../../audit/history/src/audit.ts) builds the change history.
- [`delegations.ts`](../../delegations/src/delegations.ts) rebuilds parent and child turns from
  [Computer records](../../../events/computers/main/src/delegation.ts).
- [`audit-filters.ts`](../../audit/history/src/audit-filters.ts) selects recorded event types and filters the history.

## How it connects

The event store supplies the original records, and the server decides whether a caller may
read the resulting rows.

The [event store](../../../event-store/README.md) owns the original records. The
[server](../../../../apps/server/README.md) decides whether a caller may read a result.

See the [projections guide](../README.md) for the wider context.

### Business logic

- Each saved change is applied in order, with progress recorded as the tables advance.
- Policy and discovery results are checked before a tool's status is chosen.
- Rebuilt spending rows can be compared with the existing ones.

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
