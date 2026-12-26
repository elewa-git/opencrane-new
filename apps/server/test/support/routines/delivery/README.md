# Routine delivery fixtures

Observe an existing routine without scheduling real work.

## What it is responsible for

Observe dispatch, control the clock and verify the saved input and budget used by each run.

## Main files

- [routine-dispatch-observation.ts](routine-dispatch-observation.ts)
- [routine-input-authority.ts](routine-input-authority.ts)
- [routine-prose.ts](routine-prose.ts)
- [routine-sender-clock.ts](routine-sender-clock.ts)
- [routine-spending.ts](routine-spending.ts)

## How it connects

[Routine tests](../../../routines/delivery/README.md) check when the recorded decision still
permits work.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/sender/routine-sender.test.ts
```
