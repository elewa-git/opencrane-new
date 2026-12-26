# Grant test records

Describe the inputs used to test access to an integration.

## What it is responsible for

Let the fixtures save one event at a time and simulate a delay before the permission
store catches up. Only read tests can choose to delay a permission change.

## Main files

- [Grant fixture types](grants.types.ts) keep the stream, event type, payload and
  optional silo together.

## How it connects

The [grant checks](../README.md) use the event catalogue and a test installation.
OpenFGA applies local membership and permission changes.

## How to run or test it

Use the [grant test commands](../README.md#how-to-run-or-test-it) from the repository root.
