# Document readers

Check one file inside the worker that Server starts for an upload.

## What it is responsible for

Match the name to the contents, limit the work spent on embedded documents
and give the upload handler a fixed reason if a file fails inspection.

## Main files

- [types-worker.ts](types-worker.ts) inspects the bytes and returns a media type.
- [office-relationships.ts](office-relationships.ts) checks link names, namespaces
  and targets before the worker accepts an Office archive.
- [inspection-refusal.ts](inspection-refusal.ts) checks the code carried in an error.

## How it connects

[Server](../../../../apps/server/src/files/inspection/types-worker.ts) supplies
the name, bytes and counters. [Submission](../../submission/src/upload.ts)
uses the refusal reader when the worker cannot accept a file.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/inspection` from the repository root.
The plain text tests cover a control character at the end of a large upload.
