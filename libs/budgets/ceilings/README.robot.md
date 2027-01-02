# Spending limit contracts

## Changes and retries

`@opencrane/budgets-ceilings` exposes [command preparation](src/ceiling-command.ts).
The [command types](src/ceiling.types.ts) keep the proposed amount, payer
and optional daily limit in step with the saved event. `CeilingInput` still
accepts a scope string from the caller. `prepareCeilingChange` checks that
scope and its required fields against
[the event schema](../../events/budgets/main/src/limits.ts). It reads `budget-<silo>`
with a ten-second default deadline. Only a matching command ID, subject, event
type and payload can return the previous receipt. The access callback receives
`true` for a new command. The writer checks the expected revision before saving.

`readQueuedCeilingReceipt` receives the validated `CeilingChange`.
It considers only events after preparation and no later
than the writer's current sequence. A saved stop must name the original change.
The receipt reports a stop request without claiming that the work has ended.
`@opencrane/budgets-ceilings/recovery` provides
[CeilingReceiptRecovery](src/ceiling-receipt-recovery.ts) for writer restart.

## Receipt access

`@opencrane/budgets-ceilings/change` provides [budgetChange](src/budget-change.ts).
Check active membership after reading history. An owner or administrator must
pass the administrator permission check to see the full receipt. A missing or
incomplete history then gives `unknown`. Other active members can only confirm
a saved change with their own `setBy` and receive the command ID and status.

## Default payer

`@opencrane/budgets-ceilings/migration` provides
[migrateBudgetDefault](src/budget-migration.ts). Stop writers or hold the writer
lease. A fresh silo or an existing default payer needs no change. Otherwise
preserve the monthly and daily limits in a single conditional `budget.ceiling_set`
at the observed sequence. A conflict fails the migration.

## Checks

[Scope tests](../../../tests/integration/models/authority/test/budget-scope.test.ts) cover migration and
[recovery tests](../../../tests/integration/models/recovery/test/budget-recovery.test.ts) exercise a writer
restart. [Server tests](../../../apps/server/test/budgets/administration/spending.test.ts) check
receipts against current membership and OpenFGA permission.
