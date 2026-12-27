# Saved instance checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Tool server instances](../README.md) › Saved instance checks

**Running a member's tool server**

Start or observe a run → **Check its saved record** → Rebuild the server status

A member may start the same tool server more than once. These definitions identify which run
was started, observed or stopped, and check who wrote the record. They also list the states
a run may have.

## What it is responsible for

Check saved fields and the writer. Leave Pod management and stop permission to the callers.

## Main files

[Instance records](mcp-instance.ts) provides start, stop and observation checks,
event definitions and the permitted states.

## How it connects

The [registry](../../../main/src/registry.ts) reads the examples.
[Tool commands](../../../../tools/instances/main/src/README.md) use the same
event names when recording what happened.

### Business logic

- A record must carry the expected fields and come from the permitted writer.
- Callers remain responsible for managing the running copy and deciding who may stop it.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/tools/test/mcp-instance.test.ts`.
The [package guide](../README.md) includes the worker checks.
