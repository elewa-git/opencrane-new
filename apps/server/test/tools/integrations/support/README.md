# Grant test records

Describe the inputs used to test access to an integration.

## What it is responsible for

Let the fixtures save one event at a time and simulate a delay before the permission
store catches up. Check the HTTP reply and the evidence left by a gateway call.

## Main files

- [Access replies](access-replies.ts) check the received page, receipt or refusal
  against the contracts used by the Web client.
- [Catalogue replies](change-replies.ts) preserve every reply field for comparisons
  with the original policy, review and publication records.
- [Dispatch examples](dispatch.ts) identify protocol messages, approval stages and
  the evidence needed when a tool call is interrupted.
- [Examples](examples.ts) name the saved events and the expected browser replies.
- [Grant fixture types](grants.types.ts) keep the stream, event type, payload and
  optional silo together.

## How it connects

The [grant checks](../README.md) use the event catalogue and a test installation.
OpenFGA applies local membership and permission changes.

## How to run or test it

Use the [grant test commands](../README.md#how-to-run-or-test-it) from the repository root.
