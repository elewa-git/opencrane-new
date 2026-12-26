# Viewing permissions

Check access before and during a live view.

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

[Viewing fixtures](../../support/viewing/README.md) supply a known desktop, permissions and
client messages.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/viewing
```
