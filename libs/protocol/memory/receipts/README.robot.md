# Memory change reply contracts

Use `@opencrane/protocol-memory-receipts` for the [validators](src/receipts.ts).
Import the [inferred types](src/receipts.types.ts) from
`@opencrane/protocol-memory-receipts/types`.

Import [the wire values](src/receipt-values.ts) from
`@opencrane/protocol-memory-receipts/values`. `MemoryChangeOutcome.Unconfirmed`
preserves the server's `unknown` reply. The browser keeps its own waiting
state until the command can be checked. The [wire tests](test/receipt-values.test.ts)
distinguish completed correction cleanup from a completed removal.

## Nightly settings and preparation

Set `dispatch` to `maintenanceDispatch` from
`@opencrane/protocol-memory-receipts/values`. Its value stays `disabled`
whether a setting or spending allowance was saved.

## Commands and status checks

Both the original POST and the status GET use the same result schema for
that operation. A success needs a non-empty `scopeId`, a non-empty
`memoryId` and a positive integer `revision`. Match these to the request
before confirming a change. A save requires `savedAt`. A correction
requires `operation: correct`, `acceptedAt` and a cleanup status.
A removal requires `operation: forget` and `hidden: true`. A pending or
unavailable cleanup needs no time. A forgotten result requires `forgottenAt`.

Only a 503 with `status: unavailable` and `reason: memory_busy` tells
[Web](../../../../apps/web/state/memory/README.md) to wait before retrying
the same save. An unconfirmed result keeps its original command id.
An access refusal clears protected data before Web reads the body.

## Checks

The [examples](test/memory-changes.test.ts) use independent messages.
They reject a missing save target, a fractional revision, a mismatched
operation, a visible fact and a completed removal with no time.
