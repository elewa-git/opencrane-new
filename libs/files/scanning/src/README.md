# ClamAV client

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Files](../../README.md) › [File scanning](../README.md) › ClamAV client

**Uploading a file to a conversation**

Pass the format check → **Verify the scanner's reply** → Accept the final verdict

A virus scan is useful only if its answer belongs to the file being uploaded. This client
sends the file to the approved scanner and checks the reply before anything is stored. A
second check follows because the virus list could expire while the upload is waiting.

## What it is responsible for

Refuse mismatched replies. Recheck the approved list and expiry before accepting the verdict.

## Main files

[scanner.ts](scanner.ts) checks the HTTPS result and returns a function that rechecks it.
[scan.types.ts](scan.types.ts) describes trusted settings, upload identity and the verdict.

## How it connects

[Server](../../../../apps/server/src/main.ts) supplies the scanner settings.
[Upload options](../../submission/src/options.types.ts) pass the same type to
[Submission](../../submission/src/upload.ts) for a member, screenshot or assistant.

### Business logic

```mermaid
flowchart TD
  decision{"Does the reply match the upload?"} -->|Yes| yesPath["Recheck the list and expiry"]
  decision -->|No| noPath["Refuse the reply"]
```

## How to run or test it

Run `nice -n 10 npx vitest run scripts/upload-scanner.test.mjs` from the repository root.
