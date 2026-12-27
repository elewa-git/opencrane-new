# Approval holds

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Approval holds

**Checking tool approvals**

Assistant requests a tool → **Hold until a decision arrives** → Report the outcome

Some tool requests must wait for a decision before they run. These tests check that the
Computer keeps each request on hold until its own matching decision arrives. A failure could
mean a tool runs too early, follows the wrong decision or reports a misleading outcome.

## What it is responsible for

The Computer holds the request and reports its outcome. Server decides whether it may run.

## Main files

- [Approval holds](approval-holds.test.ts)
- [Approval runner](approval-runner.test.ts)
- [Native requests](native-requests.test.ts)
- [Tool reports](tool-reports.test.ts)
- [Assistant message reports](message-reports.test.ts)

## How it connects

Maintainers use these results to check the turn code, which holds and reports requests while
Server decides whether they may run.

Follow the checks into [the turns code](../../src/turns/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/approvals
```
