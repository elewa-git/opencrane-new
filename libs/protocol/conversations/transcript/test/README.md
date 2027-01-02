# Transcript examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Conversation messages](../../README.md) › [Transcript and receipt names](../README.md) › Transcript examples

**Following a conversation**

Record the expected event names → **Compare them with the shared names** → Show any name that has changed

A renamed event could leave Web unable to recognise a message or receipt that was saved
correctly. These examples compare every shared name with separately recorded text. A failure
means that a name has changed or no longer matches what Web expects.

## What it is responsible for

Keep the expected names independent of the production constants.

## Main files

[Conversation events](conversation-event.test.ts) match every name to the recorded text.

## How it connects

Maintainers use the result to protect the browser stores and message display. The expected
text is kept apart from the production constants, so a mistake there cannot also change the
answer.

The [public mapping](../src/conversation-event.ts) serves browser stores and message display.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/conversations/transcript/test`.
