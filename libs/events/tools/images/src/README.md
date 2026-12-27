# Hosted image evidence

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Hosted image records](../README.md) › Hosted image evidence

**Checking a hosted tool image**

Claim an image scan → **Check the claim and its results** → Read the saved evidence

Scan results are useful only when a reader can tell which image and which attempt they
describe. These definitions check saved claims, retry requests and results for that
information. The worker still decides which files to scan.

## What it is responsible for

Check saved claims, retry requests and receipts. The worker decides which files to scan.

## Main files

[Hosted image records](hosted-image.ts) defines the event names, verdicts and their checks.

## How it connects

The [registration contract](../../registration/src/installation.ts) supplies the platform.
The [registry](../../../main/src/mcp-events.ts) and
[scanner contracts](../../../../tools/images/contracts/README.md) share the record checks.

### Business logic

- Every claim identifies the image, its platform and the scan attempt.
- Results use a fixed set of verdicts that all readers understand.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/contracts/test/receipts.test.ts`.
The [package guide](../README.md) shows a saved claim.
