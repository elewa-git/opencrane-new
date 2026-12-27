# Reading the message type

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Computer messages](../README.md) › Reading the message type

**Receiving an assistant's reply**

Decode the Computer's message → **Read its type** → Choose the full handler

Server cannot choose the right handler until it knows what kind of message a Computer has
sent. This code reads the type and leaves every other field in place for the checks that
follow.

## What it is responsible for

Give Server the message type without discarding fields needed for a later check.

## Main files

[computer-frame.ts](computer-frame.ts) checks the object with Zod.
[computer-frame.types.ts](computer-frame.types.ts) describes what callers
know before reading the full message.

## How it connects

The [bridge](../../../../apps/server/src/chat/bridge.ts) selects the next
handler. The handler checks the remaining fields and permissions.

### Business logic

- A message that passes this first check can still fail the second, for example when it
  contains a field the handler does not allow.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/frames/test/`
from the repository root. The [examples](../test/README.md) include a
message that must fail the second check.
