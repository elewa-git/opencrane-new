# Showing tool decisions

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Tool approvals in a conversation](../README.md) › Showing tool decisions

**Approving an assistant's action**

The requester makes a decision → **The card shows whether it was saved** → The requester reopens the result

After deciding on an assistant's request, a person needs to know whether their choice was
saved. These parts of the card explain why a tool is waiting, offer a check when the reply
is uncertain and open earlier results.

## What it is responsible for

Keep focus on a usable control as the card changes. Explain the result and
ask the containing screen to check an uncertain reply.

## Main files

[Decision status](approval-decision-status.component.ts) offers a check.
[Messages](approval-presentation.ts) describe the current result and
[focus handling](approval-focus.ts) moves the keyboard to the next control.
The [review](ledger/README.md) and [outcome](outcome/README.md) use the same saved card.

## How it connects

Approval cards supply the checked results, and the approval store alone can send or check a
decision.

[Approval cards](../README.md) supply the results checked by the
[approval store](../../../../../../state/tools/approvals/README.md).
Only the store can send or check a decision.

### Business logic

```mermaid
flowchart TD
  decision{"Is the reply certain?"} -->|Yes| yesPath["Show the saved result"]
  decision -->|No| noPath["Offer a status check"]
```

- An uncertain reply leads to a status check through the containing screen.
- Keyboard focus moves to a usable control whenever the card changes.

## How to run or test it

Run the [card tests](../README.md#how-to-run-or-test-it) to check the
messages and focus after an update.
