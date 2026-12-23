# File operations

This folder lists the file operations that callers can import.

## What it is responsible for

Expose the same names and error classes to Server and the infrastructure tools.

## Main files

- [index.ts](index.ts) lists the public operations in `@opencrane/files`.
- [Delivery](delivery/README.md) checks whether a list includes every saved upload.

## How it connects

[Submission](../../submission/src/README.md) checks the document and the scan.
[Storage](../../storage/src/README.md) supplies the MinIO client.

## How to run or test it

Follow the [caller checks](../README.md#how-to-run-or-test-it).
