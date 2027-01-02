# Bridge connections

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Bridge connections

**Checking the server connection**

Authenticate the connection → **Drop it during work** → Reconnect and recover reports

The link between a Computer and the server can drop in the middle of a reply. These tests
check that a lost connection stops new work and that reconnecting recovers the needed
reports. A failure could mean commands run twice, or work continues after its connection has
gone.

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

Maintainers use these results to check the bridge code and the small journal of reports it
keeps for recovery.

Follow the checks into [the bridge code](../../src/bridge/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

<details>
<summary>Technical details</summary>

Authenticate a socket, stop its work and reconnect without replaying commands.

</details>

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/bridge
```
