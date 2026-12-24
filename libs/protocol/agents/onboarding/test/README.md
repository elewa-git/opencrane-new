# Restoring welcome progress

These examples show which answers a person can reopen after signing in.

## What it is responsible for

Keep the order of saved steps, the checked answers and the requests for
changes consistent with the fields sent across the network.

## Main files

[Entry checks](onboarding-entry.test.ts) reject arbitrary addresses after sign-in.
[Survey examples](survey.test.ts) cover all four steps, malformed answers,
optional suggestions from a session and requests to edit or approve a persona.

## How it connects

The tests use [progress](../src/progress.ts), [survey answers](../../survey/README.md)
and [identity sessions](../../../identity/sessions/README.md) in memory.
They need neither a browser nor a running Server.

## How to run or test it

From the root run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test`.
