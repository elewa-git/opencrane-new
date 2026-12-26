# The welcome conversation

Restore a saved question and follow its answer until setup completes.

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

## How to run or test it

Run the [onboarding tests](../README.md#how-to-run-or-test-it).
[Chat tests](welcome-chat.store.spec.ts) cover returning to a question.
[Archive tests](welcome-archive.store.spec.ts) cover an uncertain change.
