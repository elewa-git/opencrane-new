# File operations

Give applications a shared set of file operations and help Server decide
which saved files it can return.

## What it is responsible for

Keep the same error classes for Server and the infrastructure tools.
Check the file list and the requested upload after Server checks chat access.

## Main files

- [index.ts](index.ts) lists the public operations in `@opencrane/files`.
- [Delivery](delivery/README.md) checks file list progress, finds saved uploads
  and limits the list for participants other than the creator.

## How it connects

[Submission](../../submission/src/README.md) checks the document and the scan.
[Storage](../../storage/src/README.md) supplies the MinIO client.

## How to run or test it

Follow the [caller checks](../README.md#how-to-run-or-test-it).
