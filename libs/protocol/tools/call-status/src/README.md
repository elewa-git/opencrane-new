# Call status fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Status of an approved tool call](../README.md) › Call status fields

**Recovering from a lost reply**

Load the original request → **Check the visible details** → Show the call status

Someone checking a lost reply needs the history of the call without seeing private data.
These checks define which attempt details a participant may receive. They also name the
messages exchanged with the original Computer and the possible retry results.

## What it is responsible for

Keep the attempt dates and observations with the original request.
Reject private payloads in the outer reply and in each attempt.

## Main files

[Approval messages](frames.ts) name the requests and replies exchanged with the original Computer.
[Call status](original-call.ts) checks the permitted fields and retry result.
[Reply type](original-call.types.ts) derives the public fields from that check.
[Retry choices](call-retry.ts) name the results so callers can compare them without loading the validator.

## How it connects

The approval reader loads the original request and decides whether a retry is possible,
while Events defines the outcomes and evidence used here.

The [approval reader](../../../../tools/approvals/src/original-call-status.ts)
loads the original request and decides whether a retry is possible.
[Events](../../../../events/tools/calls/src/tool-dispatch.ts) defines dispatch outcomes
and the evidence saved by the gateway.

### Business logic

```mermaid
flowchart TD
  decision{"Does it contain private content?"} -->|Yes| yesPath["Reject the reply"]
  decision -->|No| noPath["Continue checking the status"]
```

- Attempt dates and observations stay with the original request.
- Private content is rejected in both the overall reply and each attempt.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-call-status` at the root.
