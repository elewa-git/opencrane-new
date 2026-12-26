# Approval requests and waiting calls

A member needs to see requests in their chat and know what happened after approving one.

## What it is responsible for

Find requests in the member’s visible history. Check whether the last attempt
reached the service and whether the same call can still be retried.

## Main files

- [requests.types.ts](requests.types.ts) describes read settings, saved positions and the live computer reply.
- [requests.ts](requests.ts) checks the audit index against saved events, includes
  newer requests and asks about waiting calls through the
  [callback](requests.types.ts) that Server supplies.
- [waiting.ts](waiting.ts) matches a waiting call and checks the proof for a retry.
- [original-call-status.ts](original-call-status.ts) matches the decision,
  recorded outcome and computer before reporting that a retry is possible.
  Both readers use `provedUnsent` to recognise a refusal before the tool ran.

## How it connects

[Server](../../../../apps/server/src/chat/approvals/approvals.ts) checks access before
showing a saved result. [Models](../../../models/main/src/approvals.ts)
reads the approval and decides any request to try again.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/tools-approvals` from the
repository root. See the [tests](../README.robot.md#tests) for failure cases.
