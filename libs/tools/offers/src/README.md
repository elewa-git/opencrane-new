# Tool offers for chat

Choose which reviewed tools an assistant can see when it starts a turn.

## What it is responsible for

Check the requester and assistant, the saved review and the connected account.
Keep the list small enough for the computer. A tool can appear on this list
only if its permission and cost allow it.

## Main files

- [turn-tools.ts](turn-tools.ts) builds offers and checks the exact private list before use.
- [turn-tools.types.ts](turn-tools.types.ts) describes the review and policy used for a chat.
- [turn-tool-readers.ts](turn-tool-readers.ts) checks grants, member choices and accounts.
- [recall-qualification.ts](recall-qualification.ts) checks the installation’s test results.

## How it connects

[Server](../../../../apps/server/src/chat/README.md) supplies the chat and
[access checks](turn-tool-readers.ts). [Conversations](../../../conversations/main/README.md)
keeps the same offer for a retry. A tool offer grants no right to execute a call.
The agent sends calls through the gateway, which checks access again.

## How to run or test it

Run from the repository root with the [test services](../README.robot.md#turn-access).

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/turns/tools/turn-tools.test.ts
```
