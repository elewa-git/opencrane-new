# Comparing worker subscriptions

Read two manifests and report changed event names for each background job.

## What it is responsible for

Validate the saved lists and compare each job without reading events or opening a queue.

## Main files

- [registration.ts](registration.ts) checks live jobs against the event catalogue.
- [changes.ts](changes.ts) identifies additions and removals.
- [subscriptions.types.ts](subscriptions.types.ts) describes a saved subscription and a change.

## How it connects

[Dispatcher startup](../../main/src/dispatcher.ts) and [upgrades](../../main/src/upgrade.ts)
call the same comparison. The [package guide](../README.md) describes the operator workflow.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/handlers-subscriptions` from the root.
