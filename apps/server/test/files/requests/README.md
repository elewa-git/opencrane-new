# Upload requests

Exercise the first checks on a file submitted by a member.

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

[File routes](../../../src/files/README.md) translate these checks into the response a
caller sees.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/files/requests
```
