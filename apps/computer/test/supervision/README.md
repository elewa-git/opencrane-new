# Process supervision

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Process supervision

**Keeping an assistant's computer running safely**

Start the supervised processes → **Restart or stop them** → Confirm which processes remain

The Computer has a supervisor that looks after the processes it starts. After a restart, the
new process must own the right connection, and a stop must reach children that outlived
their parent. A failure in these checks could mean that messages go to the wrong process or
that work continues after it should have ended.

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

Developers changing the supervisor use these checks to confirm that it reports a complete
stop differently from one it could not verify.

Follow the checks into [the supervisor code](../../src/supervisor/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/supervision
```
