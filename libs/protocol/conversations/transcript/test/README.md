# Transcript examples

Check what Web expects a saved event to be called.

## What it is responsible for

Keep the expected names independent of the production constants.

## Main files

[Conversation events](conversation-event.test.ts) match every name to the recorded text.

## How it connects

The [public mapping](../src/conversation-event.ts) serves browser stores and message display.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/conversations/transcript/test`.
