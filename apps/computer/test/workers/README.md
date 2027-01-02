# Worker execution

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Worker execution

**Testing how workers run commands**

Check the command's input → **Select a registered worker** → Check how the reply is handled

Some commands on an assistant's computer are carried out by a worker, a program registered
to run them. These tests follow a command through input checks, worker selection and reply
handling. They help catch invalid input being accepted, or a command reaching a program that
was never registered to run it.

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

Developers changing how these workers run use the results to see whether commands still go
only to a registered worker.

Follow the checks into [the workers code](../../src/workers/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

### Business logic

```mermaid
flowchart TD
  decision{"Is a worker registered for this command?"} -->|Yes| yesPath["Send the command to that worker"]
  decision -->|No| noPath["Do not run the command"]
```

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/workers
```
