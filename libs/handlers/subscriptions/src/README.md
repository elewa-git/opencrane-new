# Comparing worker subscriptions

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Worker subscriptions](../README.md) › Comparing worker subscriptions

**Upgrading background workers**

Read both subscription lists → **Find changes per job** → Return the differences

During an upgrade, a job may start or stop responding to certain events. This code checks
the saved and proposed lists, then reports which event names were added or removed for each
job.

## What it is responsible for

Validate the saved lists and compare each job without reading events or opening a queue.

## Main files

- [registration.ts](registration.ts) checks live jobs against the event catalogue.
- [changes.ts](changes.ts) identifies additions and removals.
- [subscriptions.types.ts](subscriptions.types.ts) describes a saved subscription and a change.

## How it connects

[Dispatcher startup](../../dispatcher/src/dispatcher.ts) and [upgrades](../../dispatcher/src/upgrade.ts)
call the same comparison. The [package guide](../README.md) describes the operator workflow.

### Business logic

- Live jobs must match the event catalogue, which sets the events that should create work
  for each job.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/handlers-subscriptions` from the root.
