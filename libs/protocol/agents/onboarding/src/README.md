# Progress and entry checks

The [onboarding package](../README.md) checks which page a person can open
and which steps have already been saved.

## What it is responsible for

Check each step against its position. Give the survey the answers it can
restore and give later screens only the step numbers.

## Main files

- [progress.ts](progress.ts) checks the next page, saved steps, their times and the next step.
- [persona.ts](persona.ts) checks revisions, approval and the outcome of a restart.
- [index.ts](index.ts) provides entry and review checks to the main Protocol package.

## How it connects

[Survey](../../survey/README.md) recognises each answer.
[Welcome](../../welcome/README.md) uses the summary to check which steps
are complete. Neither check sends a request or writes a record.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test`
from the repository root. The [test guide](../test/README.md) describes the fixtures.
