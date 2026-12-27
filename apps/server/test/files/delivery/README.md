# File delivery and storage

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [File requests](../README.md) › File delivery and storage

**Sharing a file**

Accept an uploaded file → **Store and deliver it** → Confirm the Computer received it

Once a file is accepted, its contents still have to reach the Computer that needs them.
These tests check each delivery receipt and what happens when storage, scanning or a receipt
fails. A failure could mean an incomplete file arrives, or an outage is presented as a
refusal of the file itself.

## What it is responsible for

Check chunk receipts and distinguish a storage or scanner outage from a refused file.

## Main files

- [file-delivery.test.ts](file-delivery.test.ts)
- [file-scanner.test.ts](file-scanner.test.ts)
- [file-storage-failures.test.ts](file-storage-failures.test.ts)
- [file-upload-failures.test.ts](file-upload-failures.test.ts)
- [upload.test.ts](upload.test.ts) follows an accepted upload to the Computer and checks
  what happens when a receipt is lost.

## How it connects

The tests give Server's file routes a test object store and scanner, then check the
delivered bytes in a disposable Computer container.

[Upload fixtures](../../support/uploads/README.md) provide the object store and scanner used
by the file routes. The [Computer fixture](../../../../../tests/fixtures/computer/README.md)
checks the delivered bytes in a disposable container.

## How to run or test it

Start the [Server test services](../../README.md) and set `COMPUTER_TEST_IMAGE` to the
local Computer image. Run from the repository root with Docker available.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/files/delivery
```
