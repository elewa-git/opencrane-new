# Call status fields

Describe only the attempt details a participant may receive.

## What it is responsible for

Keep the attempt dates and observations with the original request.
Reject private payloads in the outer reply and in each attempt.

## Main files

[Call status](original-call.ts) checks the permitted fields and retry result.
[Reply type](original-call.types.ts) derives the public fields for the approval reader.

## How it connects

The [approval reader](../../../../tools/approvals/src/original-call-status.ts)
loads the original request and decides whether a retry is possible.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-call-status` at the root.
