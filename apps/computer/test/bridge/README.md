# Bridge connections

Authenticate a socket, stop its work and reconnect without replaying commands.

## What it is responsible for

A disconnected socket must stop admitting work. The journal keeps only the reports needed
for recovery.

## Main files

- [Conversation sessions](sessions/README.md)
- [Bridge gate](bridge-gate.test.ts)
- [Bridge gate authority](bridge-gate-authority.test.ts)
- [Bridge socket](bridge-socket.test.ts)
- [Report pressure](report-pressure.test.ts)

Local helpers include [bridge-gate-fixture.ts](bridge-gate-fixture.ts).

## How it connects

Follow the checks into [the bridge code](../../src/bridge/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/bridge
```
