# Budget settlement contracts

## Caller and inputs

The [budget actor](../../models/main/src/budgets/actor.ts) imports
`@opencrane/budgets-settlement` directly. It supplies the checked reservation,
reported usage, saved effect rows and any manual resolution for one permit.
The caller owns access checks, event order and conditional appends.
`StoredEvent` comes from [Event Store](../../event-store/main/README.md)
as a type. The checker opens no stream and accepts no client credentials.

## Local usage reports

The [private launcher](../../../apps/server/src/models-main.ts) calls
`localUsageReporter(actor)` from `@opencrane/budgets-settlement/usage`
inside the active Budget lease. The caller still checks the lease before
polling and before the final read. The same reporter and byte offset
serve both calls.

Pass the reader only the silo, its event store and `reportUsage`. Forward
each [checked provider report](../../events/effects/README.robot.md#gateway-reports)
through `deliverGatewayUsage`. The actor records a measured result or an
explicit failure through `effect` and a missing result through `uncertain`.
Pass a failure back to the reader so it can retry the same line. The
reporter never starts a writer, takes a lease or changes transport.

## Observations

`findReservation` matches the reservation ID. `observedPayload` checks the
saved model and price table before computing whole euro cents. Missing usage
can produce a zero charge only for an error. `checkedReport` checks the
observation schema or returns an uncertain outcome to the actor. An unknown tariff never
supplies a price for a new report.

`matchesObservation` requires the original permit, computer and model.
When usage is present, its price table must match. Check the calculated cost
against the amount reported for those tokens.

## Repeats and corrections

`nextReportId` skips a repeated report and suppresses another settlement
timeout after an uncertain result. The first ID is `<permitId>:<event type>`.
A correction adds a colon and the digest of the new report. Keep the digest
input, field order and comparison of optional token counts unchanged.

`reconcileCharge` starts from the new amount. Compare matching observations,
resolutions and a previous settlement in [receipt units](../replay/src/totals.ts)
before rounding. Preserve usage with the largest verified charge. Mark a
conflict when exact charges differ or an observation cannot be confirmed.
A zero amount waiting for usage cannot replace evidence. A historical
whole-cent charge with no token counts keeps its original precision.

## Resolutions

`resolvedCharge` checks the saved resolution against its reservation, permit
and named human principal. A release requires a released outcome and dispatch
records for every piece of evidence. The actor applies the result. The
[resolution command](../../models/main/src/budgets/settlement/reconciliation.ts)
checks the administrator’s permission before recording a resolution.

## Verification

Use [the local test services](../../models/main/README.robot.md#run-and-test).
Run from the repository root with a disposable PostgreSQL database in
`PG_TEST_URL`. The transport tests use local certificates.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/models/main/test/actor.test.ts libs/models/main/test/reconcile.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/budget/test/settlement apps/budget/test/usage
```

The actor and recovery cases cover repeated and conflicting receipts,
timeouts, late usage and restarts. The transport cases check that a caller
can send a saved reference without choosing the amount.
