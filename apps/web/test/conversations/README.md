# Conversation tests

Check the transcript and the requests sent when a member starts, reads or stops a chat.

## What it is responsible for

Replay the same saved rows before and after a reload. Exercise malformed requests
without sending them to a running server.

## Main files

- [Chat transcript](chat-state.test.ts) checks streamed replies, completion and stopping.
- [Workspace commands](workspace-command.test.ts) checks the identity and content of
  each outgoing message and read receipt.

## How it connects

The [transcript](../../state/conversations/turns/chat-state.ts) builds the rows a
member sees. The [workspace fixtures](../support/conversations/workspace/README.md)
validate the requests that these tests supply.

## How to run or test it

Run the two checks from the repository root.

```sh
nice -n 10 npx vitest run apps/web/test/conversations/{chat-state,workspace-command}.test.ts
```
