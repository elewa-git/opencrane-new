# Private session lifecycle

Launch isolated work and verify that a stop releases private resources.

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

Follow the checks into [the private code](../../src/private/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/private
```
