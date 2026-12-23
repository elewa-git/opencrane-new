# Status of an approved tool call

A member needs to know what happened after they approved a tool call.

## What it is responsible for

Check whether the last attempt reached the service and whether the same call
can still be retried.

## Main files

- [index.ts](index.ts) exports the reader and the computer reply type.
- [waiting.ts](waiting.ts) matches a waiting call and checks the proof for a retry.
- [original-call-status.ts](original-call-status.ts) matches the decision,
  recorded outcome and computer before reporting that a retry is possible.

## How it connects

[Server](../../../../apps/server/src/chat/approvals.ts) checks access before
showing a saved result. [Models](../../../models/main/src/approvals.ts)
reads the approval and decides any request to try again.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/tools-approvals` from the
repository root. See the [tests](../README.robot.md#tests) for failure cases.
