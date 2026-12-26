# Finished tool requests

After a decision the conversation keeps a compact result. The requester
can reopen the saved details without asking the tool to run again.

## What it is responsible for

Name the outcome, explain a cancellation and keep the times of recorded
uses separate from the time of the initial decision.

## Main files

The [result line](approval-terminal-line.component.ts) opens the details.
[Result labels](approval-terminal-words.ts) supply the words, symbol and times
for each saved outcome. Each [time row](approval-terminal.types.ts) labels
one step in the review.

## How it connects

The [approval screen](../../README.md) supplies the card. The
[message formatter](../approval-presentation.ts) uses the same result
for the visible heading and spoken updates.

## How to run or test it

Use the [card tests](../../README.md#how-to-run-or-test-it) to check final
results and the focus target after the drawer closes.
