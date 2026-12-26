# File delivery and storage

Follow an accepted file to the process that needs it.

## What it is responsible for

Check chunk receipts and distinguish a storage or scanner outage from a refused file.

## Main files

- [file-delivery.test.ts](file-delivery.test.ts)
- [file-scanner.test.ts](file-scanner.test.ts)
- [file-storage-failures.test.ts](file-storage-failures.test.ts)
- [file-upload-failures.test.ts](file-upload-failures.test.ts)

## How it connects

[Upload fixtures](../../support/uploads/README.md) provide the object store and scanner used
by the file routes.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/files/delivery
```
