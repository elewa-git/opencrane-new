# Approval holds

Keep a tool request on hold until its matching decision arrives.

## What it is responsible for

The Computer holds the request and reports its outcome. Server decides whether it may run.

## Main files

- [Approval holds](approval-holds.test.ts)
- [Approval runner](approval-runner.test.ts)
- [Native requests](native-requests.test.ts)
- [Tool reports](tool-reports.test.ts)
- [Assistant message reports](message-reports.test.ts)

## How it connects

Follow the checks into [the turns code](../../src/turns/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/approvals
```
