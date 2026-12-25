# Reading the message type

Server uses the message type to choose which handler should see the full frame.

## What it is responsible for

Give Server the message type without discarding fields needed for a later check.

## Main files

[computer-frame.ts](computer-frame.ts) checks the object with Zod.
[computer-frame.types.ts](computer-frame.types.ts) describes what callers
know before reading the full message.

## How it connects

The [bridge](../../../../apps/server/src/chat/bridge.ts) selects the next
handler. The handler checks the remaining fields and permissions.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/frames/test/`
from the repository root. The [examples](../test/README.md) include a
message that must fail the second check.
