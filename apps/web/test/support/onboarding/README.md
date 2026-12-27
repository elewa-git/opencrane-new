# Welcome test data

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website and browser tests](../../README.md) › [Website test helpers](../README.md) › Welcome test data

**Simulating first chat setup**

Supply completed survey steps → **Simulate permission or plan issues** → Check session and message calls

Workspace onboarding fixtures simulate a member moving from completed survey steps into a
first conversation without storing real answers. They model missing permissions, plan
changes and lost connections while checking session and message requests. Stale helpers
would let workspace tests miss real access blocks or failed sends.

## What it is responsible for

Supply the completed steps without storing any answers. Simulate a chat opening
with a missing permission, a change of plan or a lost connection.

## Main files

- [Survey progress](completed-survey.ts) identifies the four completed steps.
- [Welcome workspace](welcome-workspace.ts) opens a test conversation and checks
  the requests to start a session and send a message.

## How it connects

Welcome stores and workspace tests use them to exercise real conversation controls with
simulated replies.

The [welcome stores](../../../state/onboarding/README.md) receive the saved progress.
[Workspace tests](../../../src/app/features/conversations/workspace/welcome/README.md)
use these helpers to exercise the real conversation controls with simulated replies.

## How to run or test it

Run the matching Angular tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='../state/onboarding/**/*.spec.ts' --include='src/app/features/conversations/workspace/welcome/**/*.spec.ts'
```
