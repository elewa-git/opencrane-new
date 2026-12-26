# Viewer delivery

Follow a desktop frame across a connection that may be slow.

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

[Viewing fixtures](../../../support/viewing/README.md) supply a known desktop, permissions
and client messages.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/viewing/delivery
```
