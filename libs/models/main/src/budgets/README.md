# Spending limits

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Models](../../README.md) › [Model and tool access](../README.md) › Spending limits

**Paying for an assistant's work**

Receive a limit change → **Check the caller and budget writer** → Save the change

Several assistant calls can be running before their final costs are known. This folder checks
changes to spending limits and handles budget stops. The Budgets libraries check whether
another paid call can start and keep track of the money already held. Limits are kept in
euro cents.

## What it is responsible for

Check who can change a limit and handle budget stops for Models.

Budgets keeps the original payer and access deadline for each request and tracks limits in
euro cents. A running call can finish above a limit, which prevents the next paid call
from starting.

## Main files

- [budget-config.ts](budget-config.ts) checks who can change a spending limit
  and asks Budget to confirm its writer lease before saving the change.
- [budget-stop-handler.ts](budget-stop-handler.ts) handles budget stops.

These related files and guides belong to Budgets.

- [state.ts](../../../../budgets/replay/src/state.ts) rebuilds holds, spending limits and charges from saved events.
- [reservation.ts](../../../../budgets/reservations/src/reservation.ts) checks the original call and its recorded charge.
- [actor.ts](../../../../budgets/actor/src/actor.ts) handles holds, charges and releases in the order they arrive.
- [budget-migration.ts](../../../../budgets/ceilings/src/budget-migration.ts) sets the missing default payer on older installations.
- [Write recovery](../../../../budgets/writer/README.md) checks interrupted writes for the active actor.
- [budget-scope.ts](../../../../budgets/choices/src/budget-scope.ts) checks which payer or assistant the limit covers.
- [budget-page.types.ts](../../../../budgets/pages/src/budget-page.types.ts) lists what each page needs from the silo.
- [Member spending](../../../../budgets/pages/src/member-budget.ts) groups personal charges by model.
- [budget-choices.ts](../../../../budgets/choices/src/budget-choices.ts) lists available groups or assistants and their limits.
- [budget-resource.ts](../../../../budgets/choices/src/budget-resource.ts) checks that the chosen group or assistant is available.
- [ceiling-command.ts](../../../../budgets/ceilings/src/ceiling-command.ts) checks for a previous limit change on a retry.
- [pending-budget-stops.ts](../../../../budgets/stops/src/pending-budget-stops.ts) finds which unfinished turns need a stop.
- [root-budget.ts](../../../../budgets/root/src/root-budget.ts) checks which payer belongs to the work.
- [Accounting](../../../../budgets/accounting/README.md) looks up the current charge for a saved decision.
- [Budget settlement](../../../../budgets/settlement/README.md) checks receipts against the original price.
- [Reconciliation](../../../../budgets/reconciliation/README.md) covers settlement and checks who can resolve a disputed charge.

## How it connects

The decision service asks for a reservation before a call. Once the reported usage has been
checked, the budget actor works out the charge using the price saved for that call.

### Business logic

- The original payer, price and call date are kept so a later charge falls in the right
  period.
- A limit change is checked again before saving because the chosen group or assistant may
  have changed.
- A zero limit is shown separately from a missing limit or a failed read.

<details>
<summary>Technical details</summary>

[Model usage](../../../../events/models/usage/README.md) checks the saved token counts.
[Model pricing](../../../pricing/src/pricing.ts) supplies the original tariff for each
charge. Replay uses the saved call date to put the cost in the right period.

[Budget](../../../../../apps/budget/src/main.ts) owns the startup code that takes the silo lease and starts the
[budget actor](../../../../budgets/actor/src/actor.ts), which handles spending requests one at a time.
The active [private process](../../../../../apps/server/src/models-main.ts) hosts this budget writer.
The [decision service](../decision.ts) requests a reservation for a call.
A new reservation records the payer and price at zero cents. The actor
settles the cost after checking the reported usage. The
[event store](../../../../event-store/README.md) keeps the saved changes for replay.

[Server](../../../../../apps/server/src/models/budget-choices.ts) asks for one page of
choices and checks administrator access before showing it. [Budget scopes](../../../../events/fields/src/budget.types.ts)
identify the organisation, paying group or assistant. The list and the editor use
[the same replies](../../../../protocol/models/budgets/src/choices.ts) to distinguish
a zero limit from a missing limit or a failed read. A signed request may arrive
after a group or assistant changes. Check the choice again before saving it.

See the [detailed guide](README.robot.md) for reservations, limits, accounting and recovery.

</details>

## How to run or test it

After [setting up the test services](../../README.robot.md#run-and-test), run
`nice -n 10 npx vitest run tests/integration/models/recovery/test/budget-recovery.test.ts` from the repository root.
Run `nice -n 10 npx vitest run apps/server/test/budgets/admission/budget-choices.test.ts` for
page boundaries, unavailable limits and loss of access during a read.
Run `nice -n 10 npx vitest run apps/server/test/budgets/stops/bridge-budget-stop.test.ts`
to check that the computer gets the stop before any more work.

The root budget and root stop tests cover the actor and live with the
[budget actor](../../../../budgets/actor/README.md). Accounting and charge review tests live with
[Reconciliation](../../../../budgets/reconciliation/README.md).
