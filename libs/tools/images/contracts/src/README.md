# Image worker callback

The [scan type](scan.types.ts) describes one check of a tool image.

## What it is responsible for

Keep the queue handler and the worker on the same function signature.

## Main files

Use [scan.types.ts](scan.types.ts) for the saved attempt, worker callbacks,
optional cancellation signal and result.

## How it connects

The [Catalogue handler](../../../catalogue/src/hosted/hosted-image-check.ts)
passes an [event store](../../../../event-store/main/src/jetstream.ts) to
the [worker](../../../../../infra/clamav/image-worker.d.mts). See the
[package guide](../README.md) for the call sequence.

## How to run or test it

Run the check from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/tools/images/contracts -w libs/tools/catalogue
```
