# Upload requests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [File requests](../README.md) › Upload requests

**Sharing a file**

Choose a file → **Check the upload request** → See acceptance or refusal

A member who uploads a file needs a clear answer if it cannot be accepted. These tests cover
the first checks on file type, request size and malformed input, including SVG and office
files. A failure could mean an unsuitable upload gets through or the member sees the wrong
reason for a refusal.

## What it is responsible for

Check file type, request size, malformed inputs and the reasons shown when a file is
refused.

## Main files

- [file-command-refusals.test.ts](file-command-refusals.test.ts)
- [file-reasons.test.ts](file-reasons.test.ts)
- [upload-refusals.test.ts](upload-refusals.test.ts)
- [svg-upload.test.ts](svg-upload.test.ts)
- [office-upload.test.ts](office-upload.test.ts)

## How it connects

Server's file routes turn the result of these checks into the response shown to the person
uploading.

[File routes](../../../src/files/README.md) translate these checks into the response a
caller sees.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/files/requests
```
