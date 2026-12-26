# Approval message tests

Check the private approval protocol without opening a connection.

## What it is responsible for

Reject extra fields, malformed challenges and messages intended for another step.

## Main files

[Approval tests](approval.test.ts) supply independent examples of all four messages.

## How it connects

The [message checks](../src/approval.ts) run in Gateway and Approver.
[Connection tests](../../../../../apps/approver/test/README.md) verify both
certificates and refusal on replay.

## How to run or test it

Run `nice -n 10 npx vitest run libs/tools/credentials/approval/test` at the repo root.
