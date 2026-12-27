# Local file readers

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool images](../../README.md) › [Local inputs for a hosted image check](../README.md) › Local file readers

**Publishing a hosted tool**

Choose the current attempt → **Read the exact image files** → Run the independent checks

The scanner must inspect the same tool image that was saved for the attempt. The readers tie
the operator's settings to one silo and read a size-limited copy of each image file.
Signature, licence and vulnerability checks can then work from those files.

## What it is responsible for

Bind the operator's settings to a silo and read a bounded copy of each
image file before running the independent checks.

## Main files

- [operator.ts](operator.ts) checks the operator file and the scanner address.
- [bundle.ts](bundle.ts) reads the manifest, configuration and ordered image layers.
- [checks.ts](checks.ts) collects receipts for the worker and keeps the original failure reason.

## How it connects

The dispatcher selects the attempt, Ops runs the local tools and the worker receives the
collected receipts.

The [dispatcher](../../../../../apps/ops/src/dispatcher/hosted-image-inputs.ts)
selects the current attempt. The [Ops launcher](../../../../../apps/ops/src/dispatcher/images/checks.ts)
runs the local tools for these checks. The [input checks](../../contracts/src/settings.ts)
describe the files. The [package guide](../README.md) links to the checking tools.

### Business logic

```mermaid
flowchart TD
  decision{"Did the check pass?"} -->|Yes| yesPath["Give the worker its receipt"]
  decision -->|No| noPath["Give the worker the original failure reason"]
```

- The operator file and scanner address are checked before the image is used.
- When a check fails, the original reason is kept for the worker.

## How to run or test it

Run the queue cases from the root with a disposable PostgreSQL database.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/hosted-image-check.test.ts
```
