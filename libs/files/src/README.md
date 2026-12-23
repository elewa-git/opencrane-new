# Files source

The server and installation tools share the checks and storage client in this folder.

## What it is responsible for

Expose upload inspection, scan checks, fixed errors and the storage client to callers.

## Main files

- [index.ts](index.ts) lists the public operations.
- [Submission](submission/README.md) checks incoming files.
- [Storage](storage/README.md) connects to the file store.

## How it connects

Use `@opencrane/files` from the server and installation tools.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
