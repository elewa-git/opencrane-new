# Local image file tests

Use temporary files to check which inputs the worker can trust.

## What it is responsible for

Check file size limits, the scanner address, changes to private settings
and the link between the manifest and the uncompressed layers.

## Main files

[bundle.test.ts](bundle.test.ts) writes one local bundle per example.
Each example removes its directory even after a failed check.

## How it connects

The tests use the [operator settings](../src/operator.ts) and
[bundle reader](../src/bundle.ts) directly. The [Ops tests](../../../../../apps/ops/test/hosted-image-local-tools.test.ts)
also check the local signing, licence and scanning tools.

## How to run or test it

Run these file checks from the root without starting a database.

```sh
nice -n 10 npx vitest run libs/tools/images/inputs/test
```
