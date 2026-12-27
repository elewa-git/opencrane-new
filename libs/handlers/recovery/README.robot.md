# JetStream retry contract

## Retry schedule

`recoverJetStreamOperation` calls the supplied operation immediately. On
a recognised interruption it waits 100, 200, 400 and 800 milliseconds before
successive retries. A fifth failure ends the operation. The terminal error's
`cause` is the last failure. Cancellation interrupts the wait. The worker
owns the optional status reporter and the logger.

## Read boundary

`isEventInputUnavailable` recognises an `EventReadTimeoutError` from
[Projections](../../projections/main/src/event-range.infra.ts) or an unavailable
[NATS connection](../../event-store/nats/connection/src/nats-connection.ts).
An object that only copies the error name does not qualify. A dispatcher
has its own check for pull and acknowledgement failures. Its subscription
state and receipts belong to [Handlers](../main/README.robot.md).

## Verification

From the repository root run
`nice -n 10 npx vitest run --maxWorkers=1 libs/handlers/recovery/test`.
The [live reader tests](../../../apps/ops/test/replay/README.md) also
exercise the PostgreSQL checkpoint after a read interruption.
