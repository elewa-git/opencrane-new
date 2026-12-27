# The welcome conversation

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Welcome state](../README.md) › The welcome conversation

**Following the welcome conversation**

Load saved welcome → **Submit answer or continue** → Show confirmed completion

Members can leave the welcome conversation and return to their saved question. This browser
code holds their draft answer and checks whether setup is complete. It also shows whether a
finished conversation has been archived or restored.

## What it is responsible for

Check assistant availability before offering chat. A welcome without
an assistant can finish without checking a model. Stop pending reads
when access changes or the member leaves.

## Main files

[The chat store](welcome-chat.store.ts) restores the question, keeps
the draft and checks completion. [The archive store](welcome-archive.store.ts)
waits for the saved archive choice to appear in the conversation list.

[The types](welcome-chat.types.ts) describe how welcome and archive actions depend on access.
[Protocol](../../../../../libs/protocol/agents/welcome/src/choices.types.ts) names the
available scripts and the changes a receipt can confirm.

## How it connects

[The welcome page](../../../src/app/features/agents/welcome/chat/README.md)
shows the result checked by [Protocol](../../../../../libs/protocol/agents/welcome/README.md). [Progress](../progress/README.md) supplies
the survey generation before an answer. [Requests](../requests/README.md)
sends changes to Server without repeating them after a lost reply.

### Business logic

```mermaid
flowchart TD
  decision{"Assistant assigned when welcome began?"} -->|Yes| yesPath["Check model before chat"]
  decision -->|No| noPath["Continue without model check"]
```

- The welcome question follows the assistant assignment recorded when welcome began.
- The browser shows a saved answer as unfinished until the worker confirms it.
- After an archive or restore, the browser waits for the conversation list to show the saved
  choice.
- The browser stops waiting for replies if access changes or the member leaves.

## How to run or test it

Run the [onboarding tests](../README.md#how-to-run-or-test-it).
[Chat tests](welcome-chat.store.spec.ts) cover returning to a question.
[Archive tests](welcome-archive.store.spec.ts) cover an uncertain change.
