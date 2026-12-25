# Worker operations

Check requests for package installation and repository downloads before they reach the
ordinary executor.

## What it is responsible for

The installed computer refuses these operations. A separate test can supply a launcher to
check isolation and scanning requirements without enabling workers in production.

## Main files

- [Worker validation](requests/README.md) matches one operation to its registered identity and input.
- [worker-input.ts](worker-input.ts) creates and cleans a private work directory.
- [worker-registrations.ts](worker-registrations.ts) keeps one-use approvals for the active
  generation.
- [worker-dispatch.ts](worker-dispatch.ts) checks readiness and waits for the supplied worker to
  exit.
- [Refusal fields](worker-executor.types.ts) limit what the worker can tell its caller.
- [worker-executor.ts](worker-executor.ts) keeps disabled operations out of the normal executor.

## How it connects

The [entrypoint](../entrypoint.ts) installs the input filter. The [dispatch
tests](../../test/workers/worker-dispatch.test.ts) supply a controlled launcher and check what happens
if the worker exits early.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/workers/worker-dispatch.test.ts
```
