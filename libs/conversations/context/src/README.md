# Context readers

The reader decides which part of an authorised conversation can accompany a new turn.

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

[Turn history](../../main/src/turns/history/turn-context.ts) passes the saved
events. [Conversation prose](../../../events/conversations/prose/README.md)
checks the text before a reader includes it.

## How to run or test it

From the repository root run
`nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/context/test/`.
See [the test guide](../test/README.md) for the shared discussion cases.
