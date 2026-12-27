# Computer control

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Computer access](../README.md) › Computer control

**Taking over a Computer**

Ask to take control → **Check grant and writer** → Operate the desktop

These tests rehearse a person taking over a Computer from an assistant, although temporary
desktop control is switched off in ordinary use. They include a withdrawn permission that
the authorisation service has yet to register. A failure could mean that someone without
permission gains control, or that two sessions type into the same desktop.

## What it is responsible for

Check the grant needed to take control of a Computer and the lease that keeps one writer
active.

## Main files

- [takeover-desktop-access.test.ts](takeover-desktop-access.test.ts) checks saved membership
  and grants that OpenFGA has yet to withdraw.
- [takeover-http.test.ts](takeover-http.test.ts) checks request order and safe error replies.
- [takeover.test.ts](takeover.test.ts)
- [writer-lease.test.ts](writer-lease.test.ts)
- [Handover examples](examples.ts) pin the expected stop messages and saved control records.
- [Control over the Computer connection](bridge/README.md) covers delayed and lost replies.

## How it connects

Maintainers use the results to check that Server's desktop control accepts the right person
and keeps one active writer.

[Desktop control](../../../../../libs/computers/control/main/README.md) checks
requests. [Leases](../../../../../libs/computers/control/leases/README.md)
checks which session can send input. [Viewing fixtures](../../support/viewing/README.md) supply a known desktop, permissions and
client messages.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/control
```
