# Process supervision

Keep the supervisor responsible for its own children during restarts and shutdown.

## What it is responsible for

A restarted process must own the right socket. A stop must also reach child processes that
have outlived their parent.

## Main files

- [Supervisor identity](supervisor-identity.test.ts)
- [Supervisor restart](supervisor-restart.test.ts)
- [Supervisor stop](supervisor-stop.test.ts)
- [Bridge messages](../../../../tests/fixtures/computer/src/examples/bridge-examples.ts) identify requests and replies.
- [Stop results](../support/bridge-examples.ts) distinguish complete and unverified stops.

Local helpers include [pause-bridge-codex.ts](pause-bridge-codex.ts).

## How it connects

Follow the checks into [the supervisor code](../../src/supervisor/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/supervision
```
