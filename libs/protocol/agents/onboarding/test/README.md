# Restoring welcome progress

These examples show which answers a person can reopen after signing in.

## What it is responsible for

Check the saved answers, the position and the next step a member can resume.

## Main files

[Entry checks](onboarding-entry.test.ts) reject arbitrary addresses after sign-in.
[Progress examples](survey.test.ts) cover the saved answer in all six states,
malformed times, positions and steps, and answers that need correcting.

## How it connects

The tests use [progress](../src/progress.ts) and [survey answers](../../survey/README.md) in memory.
They need neither a browser nor a running Server.

## How to run or test it

From the root run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test`.
