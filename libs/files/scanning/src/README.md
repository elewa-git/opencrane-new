# Scan results

Give the scanner and the upload handler one description of a verified result.

## What it is responsible for

Keep clean, infected and outdated verdicts compatible with the saved event.

## Main files

[scan.types.ts](scan.types.ts) derives the result type from the event contract.

## How it connects

[Upload options](../../submission/src/options.types.ts) pass the same type to
[Submission](../../submission/src/upload.ts) for a member, screenshot or assistant.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/files-scanning` from the repository root.
