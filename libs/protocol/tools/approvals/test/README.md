# Approval message examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Tool approval cards](../README.md) › Approval message examples

**Approving an assistant's action**

Load a sample card → **Test choices and replies** → Refuse damaged messages

A member should be offered a decision only when the card can be read properly. These tests
cover older cards, damaged evidence, incomplete pages and decisions with extra fields. A
failure could mean that a valid old card becomes unreadable, or that a malformed message is
accepted.

## What it is responsible for

Keep old cards readable and reject malformed evidence, incomplete pages
and extra fields in the decision.

## Main files

The [approval suite](approvals.test.ts) covers dates, permit uses,
cancellation, the request digest and the save confirmation.

## How it connects

Developers use the examples to check dates, permit uses, cancellation and save confirmation
without a running gateway or event store, while Server checks access and replay separately.

The tests exercise the [message checks](../src/approvals.ts) without a
running gateway or event store. [Server](../../../../../apps/server/test/tools/approvals/decisions/approvals.test.ts)
checks access and replay separately.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/approvals/test` at the root.
