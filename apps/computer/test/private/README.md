# Private session lifecycle

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Private session lifecycle

**Running private work on an assistant's computer**

Start an isolated session → **Stop it and withdraw access** → Confirm its resources are released

Some assistant work runs in a private session with its own process and thread. When that
work is cancelled, its access must end while the process is still being removed. These
checks follow a session from launch to clean-up, and a failure could mean that stopped work
kept its access or left private resources behind.

## What it is responsible for

An isolated run owns its process and thread. Cancellation must revoke access while the
process is being removed.

## Main files

- [Starting a private Codex process](launch/README.md)
- [Private session](private-session.test.ts)
- [Private stop](private-stop.test.ts)
- [Private supervisor](private-supervisor.test.ts)
- [Private termination](private-termination.test.ts)
- [Private thread loads](private-thread-loads.test.ts)

## How it connects

Developers changing how the Computer starts, supervises or ends private work use these
results to confirm that a stop still releases what the session held.

Follow the checks into [the private code](../../src/private/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/private
```
