# Local file readers

The scanner must inspect the exact tool image in the saved attempt.

## What it is responsible for

Bind the operator's settings to a silo and read a bounded copy of each
image file before running the independent checks.

## Main files

- [operator.ts](operator.ts) checks the operator file and the scanner address.
- [bundle.ts](bundle.ts) reads the manifest, configuration and ordered image layers.
- [checks.ts](checks.ts) collects receipts for the worker and keeps the original failure reason.

## How it connects

The [dispatcher](../../../../../apps/ops/src/dispatcher/hosted-image-inputs.ts)
selects the current attempt. The [Ops launcher](../../../../../apps/ops/src/dispatcher/images/checks.ts)
runs the local tools for these checks. The [input checks](../../contracts/src/settings.ts)
describe the files. The [package guide](../README.md) links to the checking tools.

## How to run or test it

Run the queue cases from the root with a disposable PostgreSQL database.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/hosted-image-check.test.ts
```
