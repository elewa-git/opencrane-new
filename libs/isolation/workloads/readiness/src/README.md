# Memory readiness source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Isolation](../../../README.md) › [Computer and tool workloads](../../README.md) › [Personal Memory readiness checks](../README.md) › Memory readiness source

Prepare private Memory keys → **Check the keys again** → Start the personal turn

This folder contains the last ownership check on Memory keys before a personal turn, along with the refusal shared by personal Memory checks.

## Main files

- [package-readiness.ts](package-readiness.ts) checks the key directory and returns a function that can check it again. It is the package root.
- [loaded-memory-refused.ts](loaded-memory-refused.ts) defines the shared refusal. It is the `/refusal` entry and loads no projections code.

## Boundaries

The readiness check only reads and verifies. Projections supplies the checks on the key files. Creating keys and setting their permissions happen before this code runs.

## Who calls it

Service code calls the readiness check while admitting a personal turn. Other personal Memory checks can import the refusal on its own.

## How to test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-workloads-readiness
```

See the [package guide](../README.md) for the decision flow and the [technical guide](../README.robot.md) for exact contracts.
