# Native refusal tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Conversation events](../../README.md) › [Conversation activity](../README.md) › Native refusal tests

**Following an assistant's work in chat**

Receive an unsupported request → **Test the refusal record** → Save the safe outcome

Sometimes an assistant's Computer receives a request that it cannot grant, and the chat
needs a safe record of the refusal. These tests try every known request kind, an unknown
kind, an unexpected field and an attempted approval. A failure could mean that private
request text reaches the history, that a refusal is recorded as permission, or that a
genuine refusal cannot be saved.

## What it is responsible for

Verify that each known request kind and refusal can be saved. Keep request
text and permissions out of refusal records.

## Main files

[Native request tests](native-request.test.ts) exercise valid combinations,
an unexpected field, an unrecognised kind and an attempted approval.

## How it connects

The examples compare the [report names](../../reports/src/native.ts) with
independent values before exercising the [saved checks](../src/native-request.ts).

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/conversations/activity/test`.
