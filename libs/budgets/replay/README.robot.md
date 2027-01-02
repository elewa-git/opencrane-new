# Budget replay rules

See [Budget replay](README.md) for the callers and the [budget event checks](../../events/budgets/README.md)
for the data recorded by the writer.

## Position and state

Import `stateSchema` and `emptyBudget` from `@opencrane/budgets-replay/snapshot`.
Import `applyBudget` from `@opencrane/budgets-replay`. Replay accepts
[checked metadata](../../events/envelope/README.robot.md#metadata) with data
that still needs validation. It ignores other streams before inspecting their
data. For a budget event it records the position before checking the fields.
Import the types `BudgetState`, `ModelCall`, `ModelUsage` and `ReportedUsage`
from `@opencrane/budgets-replay/types`. The first two follow the saved snapshot
and call schemas. `ReportedUsage` also identifies the tariff used for a receipt.
Parse a saved snapshot before applying newer events. With no snapshot,
`emptyBudget()` starts at sequence zero with zero spending authority.
Pass the mutable state, saved event and its stream sequence to `applyBudget`.
The caller must process events from one silo in order and discard the state
if replay fails. Non-budget events have no effect.

## Limits and stops

Import `budgetStopId`, `scopeStopId` and `exceededReasons` from
`@opencrane/budgets-replay/active-stops` to decide whether a call may start. Import
`budgetStopMessage` from `@opencrane/budgets-replay/stop-message` to explain a refusal.
Import `matchesScope` from `@opencrane/budgets-replay/limit-coverage` to check whether
a limit covers a payer or assistant. None of these functions change the state.

## Holds and charges

Use `@opencrane/budgets-reservations` to read the call, reservation,
charge and final outcome. Both provider fields may be absent on an older
call. A partial choice is invalid. Retain the payer recorded on the hold
when an older call has no payer field of its own.

Import `totals`, `budgetSummary`, `wholeCents`, `settledUnits` and `receiptUnits` directly
from `@opencrane/budgets-replay/totals`. These calculations do no I/O.
`receiptUnits` checks reported use against the price table saved on the
call. A charge with no token report keeps its recorded cent amount.
Keep the largest applicable charge when the same hold receives a later
settlement. [Pricing](../../models/pricing/README.robot.md) defines the
conversion between exact units and whole euro cents.

## Verification

[Field checks](test/budget-replay-fields.test.ts) cover invalid calls,
unmatched charges, saved payer identity and older limit records.
[Writer recovery](../../../tests/integration/models/recovery/test/budget-recovery.test.ts) exercises
the same functions using the event store.
