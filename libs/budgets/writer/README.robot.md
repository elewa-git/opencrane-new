# Budget writes and recovery

## Construction

Import `BudgetWriter` from `@opencrane/budgets-writer`. Supply an event store,
silo id and a synchronous callback that applies a confirmed row. The caller
owns the lease and serialises commands. Only the service starts the process.

Use `AppendBudgetChange` from `@opencrane/budgets-writer/types` for a
budget operation that supplies the event name and fields. The type accepts
only registered budget names. The catalogue checks the payload for the
selected change before the store accepts a write.

## Recovery

- `ready` allows the next request. `recovering` retains the original event,
  expected sequence and publication evidence until its outcome is known.
- A read with no later events cannot rule out a delayed publication.
  Keep blocking new decisions until recovery resolves the pending command.
- `ownership-lost` prevents further writes. See the
  [actor recovery rules](../../models/main/src/budgets/README.robot.md#budget-writer-recovery)
  for the exception that permits enabling managed calls.
- Keep the original access callback on a retry. `accessDeadline` caps the
  check at two seconds and preserves an earlier deadline.

## Settlement jobs

Import `settlementHandler` from `@opencrane/budgets-writer/settlement-handler`.
Ops registers this handler for observed and resolved effects and lost Computers.
A failed request must fail the job so the queue can retry the original reference.

## Verification

[Recovery tests](../../models/main/test/budget-recovery.test.ts) exercise
ambiguous replies. [Access clock tests](../../models/main/test/access-clock.test.ts)
check time limits across admission and publication.
