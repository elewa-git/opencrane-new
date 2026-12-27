# Tool offers for chat

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool offers for a chat turn](../README.md) › Tool offers for chat

**Starting a chat turn**

Read the member's choices → **Build the tool list** → Agent calls through Gateway

An assistant starts a turn with a small list of tools it can ask to use. The list is built
from the saved review, the member's choices and their connected accounts. Private Memory
also depends on the installation's test results.

## What it is responsible for

Check the requester and assistant, the saved review and the connected account.
Keep the list small enough for the computer. A tool can appear on this list
only if its permission and cost allow it.

## Main files

- [turn-tools.ts](turn-tools.ts) starts an offer and checks the exact private list before use.
- [turn-tools.types.ts](turn-tools.types.ts) describes the review and policy used for a chat.
- [turn-tool-readers.ts](turn-tool-readers.ts) checks grants, member choices and accounts.
- [recall-qualification.ts](recall-qualification.ts) checks the installation’s test results.
- [models](models/README.md) describes what is needed to offer tools for a turn.
- [offer-assembly.ts](offer-assembly.ts) checks grants and accounts, then builds a list that
  fits in the message.
- [tool-review.ts](tool-review.ts) picks the tools that an administrator reviewed and a turn
  can use.
- [private-turn-binding.ts](private-turn-binding.ts) checks that a private request comes
  from the recorded turn.
- [account-consent.ts](account-consent.ts) names the reason shown when the account owner has
  not allowed the assistant.
- [offer-log.ts](offer-log.ts) reports servers that were left out of a turn.

## How it connects

Server supplies the chat and access checks, and Conversations keeps the same list if the
message has to be delivered again.

[Server](../../../../apps/server/src/chat/README.md) supplies the chat and
[access checks](turn-tool-readers.ts). [Conversations](../../../conversations/main/README.md)
keeps the same offer for a retry. A tool offer grants no right to execute a call.
The agent sends calls through the gateway, which checks access again.

### Business logic

- A tool appears only if its permission and cost allow it.
- Seeing a tool grants no right to run it, so the gateway checks access again on every call.

## How to run or test it

Run from the repository root with the [test services](../README.robot.md#turn-access).

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/turns/tools/turn-tools.test.ts
```
