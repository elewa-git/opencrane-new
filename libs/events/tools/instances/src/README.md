# Saved instance checks

These definitions identify the run that a member started or a worker observed.

## What it is responsible for

Check saved fields and the writer. Leave Pod management and stop permission to the callers.

## Main files

[Instance records](mcp-instance.ts) provides start, stop and observation checks,
event definitions and the permitted states.

## How it connects

The [registry](../../../main/src/registry.ts) reads the examples.
[Tool commands](../../../../tools/catalogue/src/instances/README.md) use the same
event names when recording what happened.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/tools/test/mcp-instance.test.ts`.
The [package guide](../README.md) includes the worker checks.
