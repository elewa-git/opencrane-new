# Tool activity within one assistant reply

Show tool calls, commands and consent refusals beside the reply that caused them.

## What it is responsible for

Pair each tool start with its result. If the turn ends with a call still running, explain
that the result was never confirmed. Do not infer permission from a native consent request.

## Main files

The [tool reader](turn-tools.ts) matches call ids and explains saved command exit codes.

## How it connects

The [transcript](../chat-state.ts) supplies checked conversation rows in order.
The [activity panel](../../workspace/activity-panel.store.ts) reads the resulting [records](../chat-state.types.ts).

## How to run or test it

Run the [transcript tests](../chat-state.spec.ts) with completed, failed and missing reports.
Check the [activity panel](../../../../src/app/features/conversations/workspace/panel/README.md) as well.
