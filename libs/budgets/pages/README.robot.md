# Budget page contracts

## Saved state

[readBudget](src/budget-read.ts) from `@opencrane/budgets-pages` reads
`model_budgets.state` for the requested silo. A missing row raises
`Budget not initialised`. Validate the row with
[stateSchema](../replay/src/state.ts) before use. Return amounts in integer
euro cents and preserve reservations that have yet to settle.

## Deadlines and replay

The optional fourth argument passes the caller's database read options to
the snapshot query. If the third argument is an event store, read
`budget-<silo>` from `state.sequence + 1` with a separate ten-second deadline
from that store's clock. Reject an event whose silo differs. Return the
updated copy without persisting it. Without a store, return the checked
snapshot at its saved sequence.

## Page inputs

Import [BudgetPageOptions](src/budget-page.types.ts) from
`@opencrane/budgets-pages/types`. The caller supplies `silo`, `store` and
`modelDb`. The report reader checks its own progress and generation.
Server checks current access before showing a page.

## Verification

[Accounting](../../models/main/test/accounting.test.ts) checks spending
after later events. [Ops](../../../apps/ops/test/replay/replay.test.ts) compares
the projection with writer state across replay. [Server](../../../apps/server/test/budgets/admission/budget-choices.test.ts)
checks a missing or stale snapshot and a blocked read.
