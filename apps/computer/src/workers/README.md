# Worker operations

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Worker operations

**Installing packages and downloading repositories**

Receive a command request → **Identify package or repository work** → Refuse it before normal execution

Installing a package or downloading a repository brings outside code into the Computer. This
step catches those requests before they reach the ordinary executor. The installed Computer
currently refuses them, and only a separate test can exercise the planned worker.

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

The Computer's startup code places this filter ahead of the ordinary executor. Separate
tests supply a controlled launcher to check isolation and scanning requirements.

The [entrypoint](../entrypoint.ts) installs the input filter. The [dispatch
tests](../../test/workers/worker-dispatch.test.ts) supply a controlled launcher and check what happens
if the worker exits early.

### Business logic

```mermaid
flowchart TD
  decision{"Package or repository request?"} -->|Yes| yesPath["Refuse in installed Computer"]
  decision -->|No| noPath["Pass to ordinary executor"]
```

- Production workers remain disabled, so package and repository operations are refused.
- Approvals are for one use and belong to the active generation.
- Only limited refusal details are returned to the caller.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/workers/worker-dispatch.test.ts
```
