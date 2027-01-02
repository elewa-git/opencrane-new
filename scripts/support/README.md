# Upload scanner test setup

[OpenCrane](../../README.md) › [Scripts](../README.md) › Upload scanner test setup

**Setting up upload scanner tests**

Choose upload scenario → **Prepare scanner and clock** → Check server upload decision

Developers testing upload scanning need separate test data for two installations, a
connection to a real scanner and a clock that can move forward during a request without
waiting in real time. This helper sets up that test environment and lets focused clock
checks run without starting the scanner.

## What it is responsible for

Set up isolated data for two installations and connect the upload handler to the scanner. Supply an
adjustable clock for tests of expiry.

## Main files

- [`real-upload-scanner.mjs`](real-upload-scanner.mjs) builds the test environment and the clock used in the upload checks.

## How it connects

The upload test chooses the scenario and uses this setup, while the scanner service scans
the content and the server decides what happens to the upload.

The [test](../real-upload-scanner.test.mjs) chooses the scenario. The [scanner
service](../../infra/clamav/README.md) scans content and the [server](../../apps/server/README.md)
decides what happens to the upload.

See the [scripts guide](../README.md) for the wider context.

## How to run or test it

The focused clock check can run without starting the scanner. Run this from the repository root.

```sh
nice -n 10 npm test -- scripts/real-upload-scanner.test.mjs -t "fixture clock"
```
