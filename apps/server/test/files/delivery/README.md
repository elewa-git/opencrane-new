# File delivery and storage

Follow an accepted file to the process that needs it.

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

[Upload fixtures](../../support/uploads/README.md) provide the object store and scanner used
by the file routes. The [Computer fixture](../../../../../tests/fixtures/computer/README.md)
checks the delivered bytes in a disposable container.

## How to run or test it

Start the [Server test services](../../README.md) and set `COMPUTER_TEST_IMAGE` to the
local Computer image. Run from the repository root with Docker available.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/files/delivery
```
