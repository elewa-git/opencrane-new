# Turn driver

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Assistant turns](../README.md) › Turn driver

**Answering a chat message**

Accept the turn → **Supply its permitted operations** → Run the assistant reply

An assistant needs the Computer's help to answer a message, but it should not receive more
access than the work requires. This guide describes the operations available during one
turn, meaning one message and its reply. The code running that turn receives only the
operations it may call.

## What it is responsible for

Keep the permission to use a tool, a private session and the credential that authorises
a turn separate. The driver gives the runner only the operations it may call.

## Main files

[turn-driver.types.ts](turn-driver.types.ts) describes the required and optional operations.

## How it connects

The bridge, which connects the Computer to Server, supplies these operations to the turn
runner. The thread loader uses a smaller set to prepare a conversation.

The [bridge](../../bridge/README.md) provides these operations to the
[runner](../turn-runner.ts). A [thread loader](../threads/README.md) uses a smaller set.

### Business logic

- Permission to use a tool, a private session and the credential that authorises a turn are
  kept separate, so holding one does not grant the others.

## How to run or test it

Check every driver implementation from the repository root.

```sh
nice -n 10 npm run typecheck -w apps/computer
```
