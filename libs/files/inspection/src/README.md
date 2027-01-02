# Document readers

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Files](../../README.md) › [File inspection](../README.md) › Document readers

**Uploading a file to a conversation**

Start a separate worker → **Read the file contents** → Return type or refusal

An Office document can hide unsafe links or other documents inside it. These readers examine
one uploaded file at a time and limit the work spent on embedded content. The upload can
then move on to scanning or stop with a clear reason.

## What it is responsible for

Match the name to the contents, limit the work spent on embedded documents
and give the upload handler a fixed reason if a file fails inspection.

## Main files

- [types-worker.ts](types-worker.ts) inspects the bytes and returns a media type.
- [office-relationships.ts](office-relationships.ts) checks link names, namespaces
  and targets before the worker accepts an Office archive.
- [inspection-refusal.ts](inspection-refusal.ts) checks the code carried in an error.
- [models](models/README.md) describes the limits shared by a document and the files inside
  it.
- [office-parts.procedure-step.ts](office-parts.procedure-step.ts) checks each part of a modern Office archive.
- [legacy-office.logic.ts](legacy-office.logic.ts) checks the older Word, Excel and PowerPoint formats.
- [text-formats.logic.ts](text-formats.logic.ts) checks plain text and SVG uploads.

## How it connects

[Server](../../../../apps/server/src/files/inspection/types-worker.ts) supplies
the name, bytes and counters. [Submission](../../submission/src/upload.ts)
uses the refusal reader when the worker cannot accept a file.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/inspection` from the repository root.
The plain text tests cover a control character at the end of a large upload.
