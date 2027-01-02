# Viewer delivery

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Computer access](../../README.md) › [Viewing permissions](../README.md) › Viewer delivery

**Watching a Computer at work**

Join the live view → **Deliver desktop frames** → End the viewing lease

Once a viewer has joined, the desktop picture still has to reach them, perhaps over a slow
connection. These tests follow the first frame, hold back an authorisation reply and let the
viewer's lease expire while the desktop is open. A failure could mean a viewer waits without
a picture, or stays connected after the lease has run out.

## What it is responsible for

Test first-frame delivery, delayed authorisation and expiry of the viewer lease while a
desktop is open.

## Main files

- [live-view-delays.test.ts](live-view-delays.test.ts)
- [live-view-timings.test.ts](live-view-timings.test.ts)
- [view-delivery.test.ts](view-delivery.test.ts)
- [view-lease.test.ts](view-lease.test.ts)
- [live-view-proxy.test.ts](live-view-proxy.test.ts)

## How it connects

Known desktops and client messages from the viewing fixtures let maintainers trace where a
delivery problem began.

[Viewing fixtures](../../../support/viewing/README.md) supply a known desktop, permissions
and client messages.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/viewing/delivery
```
