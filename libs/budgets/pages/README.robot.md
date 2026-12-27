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

## Member summary

Use [memberBudgetSummary](src/member-budget.ts) from `@opencrane/budgets-pages/member`.
Supply the checked state, authenticated member ID, personal assistant ID
or `null`, and the current time. It reads no database or event stream.

- Count reservations by requester and original UTC month. Include a reported
  amount even if it is disputed. Unsettled calls can show a model with zero
  cents. Use [replay totals](../replay/src/totals.ts) for each model and the
  overall total, so an unsafe sum fails.
- Apply the lowest matching assistant or default paying group ceiling. An
  assigned assistant with a default payer also inherits the installation
  ceiling. Never show less than zero remaining.
- Return `null` for a missing limit and balance. Keep a zero limit and
  balance as zero. Reset at the first instant of the next UTC month.
- Follow the [member contract](../../protocol/models/budgets/src/member-budget.ts).
  [Tests](test/member-budget.test.ts) cover private totals, month changes
  and absent, inherited and zero limits.

## Page inputs

Import [BudgetPageOptions](src/budget-page.types.ts) from
`@opencrane/budgets-pages/types`. The caller supplies `silo`, `store` and
`modelDb`. The report reader checks its own progress and generation.
Server checks current access before showing a page.

## Verification

[Accounting](../reconciliation/test/accounting.test.ts) checks spending
after later events. [Ops](../../../apps/ops/test/replay/replay.test.ts) compares
the projection with writer state across replay. [Server](../../../apps/server/test/budgets/admission/budget-choices.test.ts)
checks a missing or stale snapshot and a blocked read.
