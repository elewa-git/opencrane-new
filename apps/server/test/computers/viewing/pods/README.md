# Viewing a running Computer

Run the viewer paths that depend on a real Pod.

## What it is responsible for

Exercise viewing and pausing a Computer against the development cluster. These checks need
the documented desktop fixtures.

## Main files

- [live-view-k3d.test.ts](live-view-k3d.test.ts)
- [live-view-pause.test.ts](live-view-pause.test.ts)

## How it connects

[Viewing fixtures](../../../support/viewing/README.md) supply a known desktop, permissions
and client messages.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
LIVE_VIEW_K3D=1 nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/viewing/pods
```
