# Context readers

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Earlier conversation exchanges](../README.md) › Context readers

**Preparing an assistant's reply**

Load the saved chat → **Select the permitted exchanges** → Add them to the turn

Only part of a conversation can accompany a new question to an assistant. These readers
choose that part, keeping private requests separate and giving a retried shared turn its
original view.

## What it is responsible for

Keep private requests separate. Preserve the original view of a shared
conversation when an agent retries a turn.

## Main files

- [context.types.ts](context.types.ts) describes the saved turn and the
  exchanges selected for the next request.
- [exchanges.ts](exchanges.ts) checks saved text before including it and
  keeps complete exchanges within the byte limit. An unfinished exchange
  contributes only its time and outcome.
- [private-context.ts](private-context.ts) matches requests by member and excludes
  replies to turns that used Memory.
- [shared-context.ts](shared-context.ts) selects the earlier shared discussion
  as it stood at the first start of the current turn.

## How it connects

Turn history supplies the saved events and receives the exchanges chosen for the next
request.

[Turn history](../../main/src/turns/history/turn-context.ts) passes the saved
events. [Conversation prose](../../../events/conversations/prose/README.md)
checks the text before a reader includes it.

### Business logic

```mermaid
flowchart TD
  decision{"Is the exchange complete?"} -->|Yes| yesPath["Include text if it fits"]
  decision -->|No| noPath["Include time and outcome"]
```

- Private history follows the member who asked and excludes replies from turns that used
  Memory.
- Complete exchanges must fit within the size limit, while an unfinished one contributes
  only its time and outcome.

## How to run or test it

From the repository root run
`nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/context/test/`.
See [the test guide](../test/README.md) for the shared discussion cases.
