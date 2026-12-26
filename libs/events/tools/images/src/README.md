# Hosted image evidence

These checks describe what a reader needs to identify the image and its scan attempt.

## What it is responsible for

Check saved claims, retry requests and receipts. The worker decides which files to scan.

## Main files

[Hosted image records](hosted-image.ts) defines the event names, verdicts and their checks.

## How it connects

The [registration contract](../../registration/src/installation.ts) supplies the platform.
The [registry](../../../main/src/mcp-events.ts) and
[scanner contracts](../../../../tools/images/contracts/README.md) share the record checks.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/contracts/test/receipts.test.ts`.
The [package guide](../README.md) shows a saved claim.
