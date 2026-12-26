# Setting up a personal assistant

These screens help people tell their assistant how they would like to work.

## What it is responsible for

Let a person save their preferences, resume later or skip setup.

## Main files

[Welcome](welcome/README.md) holds the survey, persona review, welcome chat
and the tests for each screen.

## How it connects

People who finish the survey can [review their private persona](welcome/README.md).
People who skip it go to the workspace once the server confirms their choice.

## How to run or test it

From the repository root, run
`nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/agents/welcome/**/*.spec.ts'`.
