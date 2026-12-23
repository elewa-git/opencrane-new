# Chat history

Find saved events without reloading all earlier messages on each request.

## What it is responsible for

Keep the first position of a saved command and the facts needed for its retry.

## Main files

- [chat-summary.ts](chat-summary.ts) tracks messages, reports, stops and Memory use.
- [list-cursor.ts](list-cursor.ts) signs and verifies the position for a list page.

## How it connects

The server reads summaries through `@opencrane/conversations/chat-summary`.
[Spending refusal recovery](../budget-refusal.ts) uses the same message facts.

## How to run or test it

Follow the [package checks](../../../README.md#how-to-run-or-test-it).
