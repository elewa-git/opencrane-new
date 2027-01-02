# Finished tool requests

[OpenCrane](../../../../../../../../../README.md) › [Applications](../../../../../../../../README.md) › [Web](../../../../../../../README.md) › [Website startup and styles](../../../../../../README.md) › [Website pages](../../../../../README.md) › [Website features](../../../../README.md) › [Tools](../../../README.md) › [Tool approvals in a conversation](../../README.md) › [Showing tool decisions](../README.md) › Finished tool requests

**Approving an assistant's action**

The requester decides → **The conversation keeps a short result** → The requester reopens the details

Once a request is finished, people may still want to know what happened. The conversation
keeps a compact result that names the outcome and explains any cancellation. The requester
can reopen the saved details whenever they need them.

## What it is responsible for

Name the outcome, explain a cancellation and keep the times of recorded
uses separate from the time of the initial decision.

## Main files

The [result line](approval-terminal-line.component.ts) opens the details.
[Result labels](approval-terminal-words.ts) supply the words, symbol and times
for each saved outcome. Each [time row](approval-terminal.types.ts) labels
one step in the review.

## How it connects

The approval screen supplies the finished card, and the same wording is used for visible
headings and spoken updates.

The [approval screen](../../README.md) supplies the card. The
[message formatter](../approval-presentation.ts) uses the same result
for the visible heading and spoken updates.

### Business logic

- Reopening the details never runs the tool again.
- The time of the decision and the times of recorded uses are shown separately.

## How to run or test it

Use the [card tests](../../README.md#how-to-run-or-test-it) to check final
results and the focus target after the drawer closes.
