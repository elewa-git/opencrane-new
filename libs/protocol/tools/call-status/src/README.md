# Call status fields

Describe only the attempt details a participant may receive.

## What it is responsible for

Keep the attempt dates and observations with the original request.
Reject private payloads in the outer reply and in each attempt.

## Main files

[Approval messages](frames.ts) name the requests and replies exchanged with the original Computer.
[Waiting calls](waiting.ts) check a waiting approval id, conversation and turn.
[Call status](original-call.ts) checks the permitted fields and retry result.
[Reply type](original-call.types.ts) derives the public fields from that check.
[Retry choices](call-retry.ts) name the results so callers can compare them without loading the validator.

## How it connects

The [approval reader](../../../../tools/approvals/src/original-call-status.ts)
loads the original request and decides whether a retry is possible.
[Events](../../../../events/main/src/tool-dispatch.ts) defines dispatch outcomes
and the evidence saved by the gateway.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-call-status` at the root.
