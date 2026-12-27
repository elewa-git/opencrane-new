# Event read recovery

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Interrupted event reads](../README.md) › Event read recovery

**Acting on a saved event**

Event request fails → **Repeat only the request** → Return the result or error

A request for the next event may fail because the store is briefly unavailable or slow to
answer. This code repeats only that request, so the work that follows a successful read is
not repeated.

## What it is responsible for

Recognise temporary read failures. Apply the retry limit to one operation at
a time and stop when the caller cancels it.

## Main files

- [Read failures](event-input.ts) recognises a store outage or read timeout.
- [Retry contracts](jetstream-recovery.types.ts) describe the operation and progress reports.
- [JetStream retries](jetstream-recovery.ts) waits between attempts and
  reports the outcome.

## How it connects

The [Ops projector](../../../../apps/ops/src/projector/README.md) controls
the lifetime of a read. The [dispatcher](../../dispatcher/src/dispatcher.ts)
supplies its own check for failed pulls and acknowledgements.

### Business logic

- Retrying stops when the request succeeds, the limit is reached or the caller cancels.

<details>
<summary>Technical details</summary>

Recover a request for events without repeating the work performed after
that request succeeds.

</details>

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/handlers-recovery` at the
repository root. The [retry tests](../test/README.md) verify delays.
