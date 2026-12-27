# Viewing permissions

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Computer access](../README.md) › Viewing permissions

**Watching a Computer at work**

Ask to watch → **Check viewing permission** → Receive the live desktop

A live desktop can show private work, so access matters both when a viewer joins and while
they keep watching. These tests cover anonymous visitors, missing or delayed permissions and
viewers who lose access partway through. A failure could mean that an outsider sees the
desktop, or that a former viewer continues to watch after their access has ended.

## What it is responsible for

Check who may watch the desktop, how a missing or delayed permission is handled and when an
existing viewer loses access.

## Main files

- [Viewing tickets](sessions/README.md) cover expiry, capacity and timing reports.
- [live-view-admission.test.ts](live-view-admission.test.ts)
- [live-view-anonymous.test.ts](live-view-anonymous.test.ts)
- [live-view-reader.test.ts](live-view-reader.test.ts)
- [live-view-unavailable.test.ts](live-view-unavailable.test.ts)
- [live-view.test.ts](live-view.test.ts)
- [Viewer delivery](delivery/README.md)
- [Viewing a running Computer](pods/README.md)

## How it connects

Maintainers use these checks alongside the narrower tests for tickets, frame delivery and
running Computers.

[Viewing fixtures](../../support/viewing/README.md) supply a known desktop, permissions and
client messages.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/viewing
```
