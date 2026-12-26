# Computer turn fields

Use these checks to read a task before and after work runs on a Computer.

## What it is responsible for

Match a task to its provider choice and its allowed final statuses.

## Main files

[Turns](turns.ts) checks chat and delegated turns on start and closure.

## How it connects

The [registered records](../../../main/src/bridge-events.ts) use these checks.
They combine [delegation fields](../../main/src/delegation.ts) with the
[provider choice](../../../models/providers/src/turn-binding.ts).

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-computers-turns`.
The [package guide](../README.md) lists the integration checks.
