# Final charges

Replace the amount held for a call with the charge supported by saved reports.

## What it is responsible for

Check the reported usage against the original call and price. If the reports
disagree, keep the conflict visible so an authorised person can review it.

## Main files

- [settlement-amount.ts](settlement-amount.ts) checks the amount and supporting usage.
- [settlement-handler.ts](settlement-handler.ts) forwards the saved event ID for settlement.
- [reconciliation.ts](reconciliation.ts) checks evidence before resolving an uncertain charge.

## How it connects

The [gateway reader](../../admission/gateway.ts) collects usage.
[Ops](../../../../../../apps/ops/src/worker.ts) runs the settlement job. It sends
the event ID to the [decision service](../../decision.ts), where the
[budget actor](../../actor.ts) can recognise a repeated report.

## How to run or test it

Start the [Models test services](../../../README.robot.md#run-and-test), then run
`nice -n 10 npx vitest run libs/models/main/test/reconcile.test.ts` from the repository root.
