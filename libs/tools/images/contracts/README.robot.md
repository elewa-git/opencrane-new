# Hosted image scan callback

## Signature

Import `Scan` from `@opencrane/tools-images-contracts/scan`. It accepts the
Event Store, silo, server ID, attempt number, image loader, scanner settings
loader, independent checks and an optional cancellation signal, in that order.

The same module supplies `Inputs` to [Ops](../../../../apps/ops/src/dispatcher/hosted-image-inputs.ts)
and the Catalogue handler. Its three methods are the callbacks above.

## Callers

The [handler](../../catalogue/src/hosted/hosted-image-check.ts) requires
`status` to be `appended` before it can complete a job. The
[worker](../../../../infra/clamav/image-worker.mjs) handles the claim and
the result. Its [declaration](../../../../infra/clamav/image-worker.d.mts)
uses the same function type as the handler.

## Verification

Run the [package checks](README.md#how-to-run-or-test-it) and the
[queue cases](../../../../apps/ops/test/hosted-image-check.test.ts).
