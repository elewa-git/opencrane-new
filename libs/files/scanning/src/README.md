# ClamAV client

Send an upload to the approved scanner and check the reply before storage.

## What it is responsible for

Refuse mismatched replies. Recheck the approved list and expiry before accepting the verdict.

## Main files

[scanner.ts](scanner.ts) checks the HTTPS result and returns a function that rechecks it.
[scan.types.ts](scan.types.ts) describes trusted settings, upload identity and the verdict.

## How it connects

[Server](../../../../apps/server/src/main.ts) supplies the scanner settings.
[Upload options](../../submission/src/options.types.ts) pass the same type to
[Submission](../../submission/src/upload.ts) for a member, screenshot or assistant.

## How to run or test it

Run `nice -n 10 npx vitest run scripts/upload-scanner.test.mjs` from the repository root.
