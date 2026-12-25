# Confirming a conversation close

A member can check the conversation name and cancel before asking to close it
permanently.

## What it is responsible for

Keep confirmation tied to the selected conversation. Restore keyboard focus
when the dialog closes.

## Main files

The [component](close-review-dialog.component.ts) keeps the opening button
beside the [confirmation sheet](close-review-dialog.component.html).

## How it connects

The [workspace](../../workspace/README.md) and [direct chat](../../direct/README.md)
supply the selection. The [close review](../../../../../../state/conversations/controls/close-review.store.ts)
keeps the original request when the response goes missing.

## How to run or test it

Run the [conversation checks](../README.md#how-to-run-or-test-it).
Check that cancelling the dialog leaves the conversation open.
