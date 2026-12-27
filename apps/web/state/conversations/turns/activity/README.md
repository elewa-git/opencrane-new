# Tool activity within one assistant reply

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Conversation state](../../README.md) › [Messages and assistant replies](../README.md) › Tool activity within one assistant reply

**Following an assistant's work**

Assistant starts a tool → **Match the start to its result** → Review the action by the reply

When an assistant runs a command, the member should be able to see how it ended. This part
places tool calls, commands and consent refusals beside the reply that caused them.

## What it is responsible for

Pair each tool start with its result. If the turn ends with a call still running, explain
that the result was never confirmed. Do not infer permission from a native consent request.

## Main files

The [tool reader](turn-tools.ts) matches call ids and explains saved command exit codes.

## How it connects

The activity panel reads these records and shows them to the member.

The [transcript](../chat-state.ts) supplies checked conversation rows in order.
The [activity panel](../../workspace/activity-panel.store.ts) reads the resulting [records](../chat-state.types.ts).

### Business logic

```mermaid
flowchart TD
  decision{"Did the turn end without a result?"} -->|Yes| yesPath["Mark the call as unconfirmed"]
  decision -->|No| noPath["Show the recorded tool status"]
```

- Each tool start is paired with its own result, and saved exit codes are explained.
- A call still running when the turn ends is shown as never confirmed.
- A consent request alone is never taken as permission.

## How to run or test it

Run the [transcript tests](../chat-state.spec.ts) with completed, failed and missing reports.
Check the [activity panel](../../../../src/app/features/conversations/workspace/panel/README.md) as well.
