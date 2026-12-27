# Viewing a running Computer

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Computer access](../../README.md) › [Viewing permissions](../README.md) › Viewing a running Computer

**Watching a Computer at work**

Prepare the development cluster → **View a running Computer** → Pause that Computer

Some viewing problems appear only when a real Computer is running. These tests open a live
view and pause a Computer on the development cluster, which must already have the documented
desktop fixtures. A failure could mean that viewing or pausing breaks in a running
environment. Missing fixtures can also stop the checks from working, so confirm the setup
first.

## What it is responsible for

Exercise viewing and pausing a Computer against the development cluster. These checks need
the documented desktop fixtures.

## Main files

- [live-view-k3d.test.ts](live-view-k3d.test.ts)
- [live-view-pause.test.ts](live-view-pause.test.ts)

## How it connects

Maintainers use the results to check viewer behaviour that depends on a running Computer,
using known permissions and client messages.

[Viewing fixtures](../../../support/viewing/README.md) supply a known desktop, permissions
and client messages.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
LIVE_VIEW_K3D=1 nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/viewing/pods
```
