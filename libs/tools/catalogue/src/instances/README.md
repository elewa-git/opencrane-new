# Personal tool instances

A member can stop their own running tool server. A later run must stay independent.

## What it is responsible for

Check the saved request and identify the workload before reporting it absent.

## Main files

- [mcp-stop.ts](mcp-stop.ts) handles a stop request and checks the run again after Kubernetes replies.

## How it connects

The [Ops worker](../../../../../apps/ops/src/worker.ts) supplies
[Isolation](../../../../isolation/README.md) and the event store.
A delayed stop never records an absence for a replacement run.

## How to run or test it

Run `nice -n 10 npx vitest run apps/ops/test/mcp-personal-k3d.test.ts`
from the repository root. See the [live test requirements](../../README.robot.md#stopping-an-instance).
