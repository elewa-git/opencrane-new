# Final charges

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Models and spending](../../../../README.md) › [Models](../../../README.md) › [Model and tool access](../../README.md) › [Spending limits](../README.md) › Final charges

**Paying for an assistant's work**

Receive a usage report → **Review an uncertain charge** → Save the resolution

Sometimes a call's final charge is disputed or uncertain. This part lets an authorised
person review the evidence and record how the charge was resolved, with a link back to the
original call.

## What it is responsible for

Check permission to read or resolve a disputed charge. Keep the decision
linked to the person, original call and evidence that support it.

## Main files

- [Budget settlement](../../../../../budgets/settlement/README.md) checks charges and repeated reports.
- [settlement-handler.ts](../../../../../budgets/writer/src/settlement-handler.ts) forwards the saved event ID for settlement.
- [effect-access.ts](effect-access.ts) checks who may review or resolve an uncertain charge.
- [reconciliation.ts](reconciliation.ts) checks evidence before resolving an uncertain charge.

## How it connects

Ops sends Budget the event ID of a saved usage report for settlement. Server loads the
history when an administrator asks to review a charge.

The [gateway reader](../../admission/gateway.ts) collects usage.
[Ops](../../../../../../apps/ops/src/worker.ts) sends the saved event ID
to the [Budget listener](../../../../../../apps/budget/src/settlement.ts).
The [budget actor](../actor.ts) checks the saved record and can recognise
a repeated report.

[Server](../../../../../../apps/server/src/effects/routes.ts) loads the requested
history before checking access. If an administrator loses access while waiting,
the route returns no record. Saving a resolution also checks that the caller
still has permission at the time of the write.

### Business logic

```mermaid
flowchart TD
  decision{"Does the reviewer still have permission?"} -->|Yes| yesPath["Continue the review or resolution"]
  decision -->|No| noPath["Return or save nothing"]
```

- Permission is needed to read or resolve a disputed charge, and it is checked again when
  the resolution is saved.
- An administrator who loses access while the history is loading receives no record.
- A repeated usage report can be recognised from the saved record.

## How to run or test it

Start the [Models test services](../../../README.robot.md#run-and-test), then run
`nice -n 10 npx vitest run libs/models/main/test/reconcile.test.ts` from the repository root.
Run `nice -n 10 npx vitest run apps/server/test/administration/effect-change.test.ts` for the
access checks after successful and failed loads.
