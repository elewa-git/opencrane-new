# Upload scanner test setup

The upload checks need a real scanner, test identities and a clock that can move forward during a
request.

## What it is responsible for

Set up isolated data for two installations and connect the upload handler to the scanner. Supply an
adjustable clock for tests of expiry.

## Main files

- [`real-upload-scanner.mjs`](real-upload-scanner.mjs) builds the test environment and the clock used in the upload checks.

## How it connects

The [test](../real-upload-scanner.test.mjs) chooses the scenario. The [scanner
service](../../infra/clamav/README.md) scans content and the [server](../../apps/server/README.md)
decides what happens to the upload.

See the [scripts guide](../README.md) for the wider context.

## How to run or test it

The focused clock check can run without starting the scanner. Run this from the repository root.

```sh
nice -n 10 npm test -- scripts/real-upload-scanner.test.mjs -t "fixture clock"
```
