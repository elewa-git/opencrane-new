# Progress and entry checks

The [onboarding package](../README.md) checks which page a person can open
and which steps have already been saved.

## What it is responsible for

Check each step against its position. Give the survey the answers it can
restore and give later screens only the step numbers.

## Main files

- [routes.ts](routes.ts) gives Web and Server the same command paths and receipt addresses.
- [entry.ts](entry.ts) names the saved welcome states and checks the next page without loading answers.
- [progress.types.ts](progress.types.ts) describes the survey Web can restore.
- [progress.ts](progress.ts) checks the current state, saved steps, their times and the next step.

## How it connects

[Survey](../../survey/README.md) recognises each answer.
[Welcome](../../welcome/README.md) uses the summary to check which steps
are complete. Neither check sends a request or writes a record.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test`
from the repository root. The [test guide](../test/README.md) describes the fixtures.
