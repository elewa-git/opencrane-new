# Computer turn fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Computer events](../../README.md) › [Computer turn records](../README.md) › Computer turn fields

**Running work on a Computer**

Start a turn → **Check task and provider** → Save the final status

An assistant's Computer may answer a chat message or finish a task handed over by another
turn. Each saved turn needs to show which task ran, which provider was chosen and how it
ended. These checks read those details when a turn starts and again when it closes.

## What it is responsible for

Match a task to its provider choice and its allowed final statuses.

## Main files

[Turns](turns.ts) checks chat and delegated turns on start and closure.

## How it connects

The [registered records](../../../main/src/bridge-events.ts) use these checks.
They combine [delegation fields](../../main/src/delegation.ts) with the
[provider choice](../../../models/providers/src/turn-binding.ts).

### Business logic

- A turn must match its task to the provider chosen for it.
- A closed turn may only carry a final status allowed for that kind of task.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-computers-turns`.
The [package guide](../README.md) lists the integration checks.
