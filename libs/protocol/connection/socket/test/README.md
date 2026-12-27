# Socket message examples

These tests pass example messages through the same validators as the browser
and Server.

## What it is responsible for

Keep the two directions distinct and check which details can reach a
member’s browser. Run these tests without a network or database.

## Main files

- [Requests and replies](messages.test.ts) exercise greetings, event checks
  and member subscriptions, including bad positions and unsupported versions.
- [Conversation frames](conversation-frames.test.ts) check private output,
  notices that spending has stopped and member budgets. A frame is one
  message received over the WebSocket. The request examples reject an
  attempt to name a different member, assistant or spending limit.

## How it connects

These tests check [the combined contract](../src/README.md) against examples
with independent field values. The [Server tests](../../../../../apps/server/test/conversations/realtime/README.md)
also check who actually receives each reply.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/connection/socket/test`
from the repository root.
