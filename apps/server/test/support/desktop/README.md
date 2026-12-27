# Desktop and takeover fixtures

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › Desktop and takeover fixtures

**Watching or taking over a Computer**

Open the Computer view → **Request to watch or take control** → Check what the person can do

A member who can read a chat can view its assistant's whole desktop. Taking control is a
separate permission, and it is switched off in ordinary use. These helpers provide an
isolated desktop and control the timing of each request. A failure could mean that someone
saw or controlled a Computer when they should not have.

## What it is responsible for

Start an isolated desktop and control the timing of requests to watch or take over a
Computer.

## Main files

- [desktop-fixture-command.ts](desktop-fixture-command.ts)
- [desktop-pod.ts](desktop-pod.ts)
- [screenshot-desktop.ts](screenshot-desktop.ts)
- [takeover-clock.ts](takeover-clock.ts)
- [takeover-probe.ts](takeover-probe.ts)

## How it connects

Computer tests use this desktop to check what a person can view and when a writer may take
control, without making that control available to members.

[Computer tests](../../computers/README.md) check what a person can view and when a writer
may take control.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/control
```
