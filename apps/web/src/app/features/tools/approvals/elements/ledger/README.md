# Reviewing a requested action

The approval drawer shows what an assistant wants to send, where it will go
and when the permission would expire.

## What it is responsible for

Show only what the saved review supplies. Identify the requester without
exposing an internal account identifier.

## Main files

The [review](approval-ledger.component.ts) chooses the requester label.
The [template](approval-ledger.component.html) pairs the label with the
saved tool details and the [styles](approval-ledger.component.css) arrange them.

## How it connects

[Approval cards](../../README.md) open this review. The
[shared time formatter](../../../../../../../state/presentation.ts)
shows dates in the same time zone as the conversation.

## How to run or test it

Use the [card tests](../../README.md#how-to-run-or-test-it) to check the
target, identity and destination in the drawer.
