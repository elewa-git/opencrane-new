# Showing tool decisions

A person can see why a tool is waiting, check whether a decision was saved
and open a previous result.

## What it is responsible for

Keep focus on a usable control as the card changes. Explain the result and
ask the containing screen to check an uncertain reply.

## Main files

[Decision status](approval-decision-status.component.ts) offers a check.
[Messages](approval-presentation.ts) describe the current result and
[focus handling](approval-focus.ts) moves the keyboard to the next control.
The [review](ledger/README.md) and [outcome](outcome/README.md) use the same saved card.

## How it connects

[Approval cards](../README.md) supply the results checked by the
[approval store](../../../../../../state/tools/approvals/README.md).
Only the store can send or check a decision.

## How to run or test it

Run the [card tests](../README.md#how-to-run-or-test-it) to check the
messages and focus after an update.
