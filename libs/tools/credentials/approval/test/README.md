# Approval message tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal key approval](../README.md) › Approval message tests

**Testing personal key approval**

Write sample approval messages → **Check valid and altered copies** → Test real connections separately

Gateway and Approver must agree on exactly what each approval message means. These tests use
independent examples of all four messages, then add extra fields, damage challenges or
present a message at the wrong step. A failure could mean that one service accepts a message
it should refuse, or rejects a valid one.

## What it is responsible for

Reject extra fields, malformed challenges and messages intended for another step.

## Main files

[Approval tests](approval.test.ts) supply independent examples of all four messages.

## How it connects

Maintainers run these checks without opening a connection, while separate connection tests
cover certificates and replayed messages.

The [message checks](../src/approval.ts) run in Gateway and Approver.
[Connection tests](../../../../../apps/approver/test/README.md) verify both
certificates and refusal on replay.

## How to run or test it

Run `nice -n 10 npx vitest run libs/tools/credentials/approval/test` at the repo root.
