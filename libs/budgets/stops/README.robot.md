# Turn spending stop contracts

## Budget reads

Import the [turn checks](src/budget-turn.ts) from `@opencrane/budgets-stops/turn`.
Use the caller's event store, silo and deadline. The [summary](../../event-store/reads/summary/src/stream-summary.ts)
named `turn-budget-stops` keeps four entries per store. It applies
[budget events](../replay/README.robot.md) to `budget-<silo>` in order.
Renewal reads only later rows while the summary remains available.

- `requireDescendantAllowance` rejects a missing or stopped run. Match the
  original turn and thread, requester, conversation, assistant, computer,
  generation and paying group. [Models](../../models/decisions/native-delegation/src/descendant-admission.ts)
  checks the other grants separately.
- `turnBudgetStop` checks the work at the human message position using the
  current time. [Conversations](../../conversations/admission/main/src/admission.ts)
  also checks current access.
- `turnBudgetStopDetails` reads the stop and calls at one position. A saved
  stop ID takes precedence. Reject a missing reference with `Saved stop unavailable`.
  Filter the reasons to the work's scope. If there is no stop, return the
  position, an absent stop and an empty list.

## Calls

Include only calls for the requested turn and conversation. Sort by the first
reservation or unreserved admission. Include paid calls only once. A confirmed
non-dispatch releases the hold. Keep an uncertain settlement or an admitted
call without a final result visible as possibly sent even after expiry.
Show a settled charge in integer euro cents. An unsettled call without an
admission is held until expiry. Report zero held cents for held and possibly
sent calls in this view.

## Request and stop types

Import [BudgetStopQuery and BudgetStop](src/budget-stop.types.ts) from
`@opencrane/budgets-stops/types`. A query identifies the admitted work and
the message sequence. Supply `recordedStopId` when a spending stop was
saved in the conversation. Only a spending stop carries the reason and
reference needed for delivery.

## Delivery

Use [pendingBudgetStops](src/pending-budget-stops.ts) from
`@opencrane/budgets-stops/pending`. Pass the saved rows and closed turn IDs.
Keep the first stop with a reason per turn. Exclude turns already closed or
completed or failed anywhere in these rows. Leave the caller's set unchanged.
[Turn reports](../../events/conversations/reports/src/computer-report-type.ts)
name the terminal events. The [bridge](../../../apps/server/src/chat/budgets/bridge-budget-stops.ts)
owns retries.

## Verification

[Server tests](../../../apps/server/test/budgets/stops/README.md) check delivery,
missing references, reconnection and charges. Test [admission races](../../../apps/server/test/budgets/admission/budget-admission-races.test.ts)
and both [personal](../../../tests/integration/models/delegation/test/descendant-admission.test.ts)
and [shared](../../../tests/integration/models/delegation/test/shared-descendant-admission.test.ts)
delegated work with disposable services.
