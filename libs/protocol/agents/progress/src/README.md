# Saved survey and step summary

The [progress package](../README.md) checks which steps a person has saved.

## What it is responsible for

Check each step against its position. Give the survey the answers it can
restore and give later screens only the step numbers.

## Main files

- [progress.types.ts](progress.types.ts) describes the survey Web can restore.
- [progress.ts](progress.ts) checks the state, saved steps, their times and the next step.
  It also provides the summary that leaves out the answers.

## How it connects

[Survey](../../survey/README.md) recognises each answer.
[Welcome](../../welcome/README.md) uses the summary to check which steps
are complete. Neither check sends a request or writes a record.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/progress/test`
from the repository root. The [test guide](../test/README.md) describes the fixtures.
