# Worker execution

Validate worker input and route commands only to a registered executor.

## What it is responsible for

Only the registered worker may execute the command. The tests follow input checks, selection
and reply handling.

## Main files

- [Worker dispatch](worker-dispatch.test.ts)
- [Worker executor](worker-executor.test.ts)
- [Worker input](worker-input.test.ts)
- [Worker registrations](worker-registrations.test.ts)
- [Worker request](worker-request.test.ts)

## How it connects

Follow the checks into [the workers code](../../src/workers/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/workers
```
