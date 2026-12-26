# Final charges

Replace the amount held for a call with the charge supported by saved reports.

## What it is responsible for

Check the reported usage against the original call and price. If the reports
disagree, keep the conflict visible so an authorised person can review it.

## Main files

- [settlement-amount.ts](settlement-amount.ts) checks usage, the amount and repeated timeout reports.
- [settlement-handler.ts](../../../../../budgets/writer/src/settlement-handler.ts) forwards the saved event ID for settlement.
- [effect-access.ts](effect-access.ts) checks who may review or resolve an uncertain charge.
- [reconciliation.ts](reconciliation.ts) checks evidence before resolving an uncertain charge.

## How it connects

The [gateway reader](../../admission/gateway.ts) collects usage.
[Ops](../../../../../../apps/ops/src/worker.ts) runs the settlement job. It sends
the event ID to the [decision service](../../decision.ts), where the
[budget actor](../actor.ts) can recognise a repeated report.

[Server](../../../../../../apps/server/src/effects/routes.ts) loads the requested
history before checking access. If an administrator loses access while waiting,
the route returns no record. Saving a resolution also checks that the caller
still has permission at the time of the write.

## How to run or test it

Start the [Models test services](../../../README.robot.md#run-and-test), then run
`nice -n 10 npx vitest run libs/models/main/test/reconcile.test.ts` from the repository root.
Run `nice -n 10 npx vitest run apps/server/test/administration/effect-change.test.ts` for the
access checks after successful and failed loads.
