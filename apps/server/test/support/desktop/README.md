# Desktop and takeover fixtures

Provide a controllable desktop for viewing and takeover tests.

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

[Computer tests](../../computers/README.md) check what a person can view and when a writer
may take control.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/control
```
