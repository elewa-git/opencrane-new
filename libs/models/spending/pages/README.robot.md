# Spending page contracts

## Imports

Import `loadPage` directly from the report's subpath of
`@opencrane/models-spending-pages`. Supply [BudgetPageOptions](../../../budgets/pages/src/budget-page.types.ts),
the [checked query](../../../protocol/models/spending/README.robot.md) and
the signing secret. Only Server may disclose a result after checking current
Owner or Admin access. No cursor grants permission to read spending data.

| Report | Rows | Required position |
| --- | --- | --- |
| [`/calls`](src/spending-calls-page.ts) | Reservations by original UTC month, payer and assistant | Budget stream |
| [`/effects`](src/spending-effects-page.ts) | Recorded changes, optionally by permit | Whole silo log |
| [`/current`](src/current-effects-page.ts) | Latest amount and conflicts per permit | Whole silo log |

## Spending page continuations

The [cursor reader](../cursors/README.robot.md) checks the signed report,
silo and filters before any store or database access. Sign the saved table
generation and last position only if the query returned another page.
Preserve the nullable `next`, `sequence` and `generation` fields.
Each report has a distinct `SpendingRestart` class. Server imports it from
the matching subpath of `@opencrane/models-spending-cursors`.

## Deadlines and rebuilding

[All readers](src/spending-page.ts) share one two-second deadline per
page, including the event position and SQL. Record the required position
once. The last two reports include evidence outside the budget stream.
An unrelated event can therefore leave call pages available while both
other reports return 503. No page reads the full event history.

The [accounting reader](../../../budgets/accounting/src/spending-pages.infra.ts)
uses a bounded query. Calls and changes recheck the generation after
reading the rows. Current charges check the position during the query.
An old continuation or a replaced generation requires a restart. The
[Server routes](../../../../apps/server/src/models/README.md) recheck
access after a successful or failed read. An authorised reader receives
409 for a restart and 503 when the data is unavailable.

## Verification

Use PostgreSQL, NATS and OpenFGA for the [call](../../../../apps/server/test/budgets/spending/spending.test.ts),
[recorded change](../../../../apps/server/test/budgets/spending/spending-effects.test.ts)
and [current charge](../../../../apps/server/test/budgets/spending/current-effects.test.ts)
tests. [Cursor tests](../cursors/test/spending-position.test.ts) cover
malformed continuations and invalid positions.
