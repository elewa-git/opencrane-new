# Setting up a personal assistant

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Website features](../README.md) › Setting up a personal assistant

**Setting up a personal assistant**

Open the welcome survey → **Share working preferences** → Review the private persona

An assistant is more useful when it knows how someone likes to work. These screens ask a new
member about their preferences and lead to a private persona they can review. Anyone short
of time can resume later or skip setup.

## What it is responsible for

Let a person save their preferences, resume later or skip setup.

## Main files

[Welcome](welcome/README.md) holds the survey, persona review, welcome chat
and the tests for each screen.

## How it connects

New members can finish or skip these screens before opening the workspace. Finishing setup
does not start a personal conversation or approve any spending.

People who finish the survey can [review their private persona](welcome/README.md).
People who skip it go to the workspace once the server confirms their choice.

### Business logic

- Preferences can be saved, so a person can leave the survey and continue later.
- Finishing the survey leads to a review of the private persona.
- Skipping leads to the workspace once the server confirms that choice.

## How to run or test it

From the repository root, run
`nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/agents/welcome/**/*.spec.ts'`.
