# File operations

Follow an attachment from the upload request to the stored bytes.

## What it is responsible for

Run file checks and supply a storage client. The server records the outcome
and decides whether a member may open the attachment.

## Main files

- [index.ts](index.ts) lists the public operations in `@opencrane/files`.
- [Submission](submission/README.md) checks the document and the scan result.
- [Storage](storage/README.md) reads and writes the bytes in MinIO.

## How it connects

The [server](../../../../apps/server/src/main.ts) connects both services.
The [upload route](../../../../apps/server/src/files/routes.ts) puts the checks in
order. A retry can reuse the result recorded by the [file command](../../../../apps/server/src/files/commands.ts).

## How to run or test it

Run `nice -n 10 npm run typecheck -w libs/files/main` from the repository root.
