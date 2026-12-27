# Grant test records

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Tool requests](../../README.md) › [Integration access and changes](../README.md) › Grant test records

**Checking access to an integration**

Save an access change → **Delay the permission update** → Check the reply and tool call

Access changes can take a moment to reach the permission service. These records let tests
save one event at a time and simulate that delay, using known inputs and expected browser
replies. They also describe the evidence left when a tool call is interrupted, so a mismatch
can reveal a wrong reply or missing evidence.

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

Grant checks load these records into a test installation, where local membership and
permission changes are applied before the replies are compared with the contracts used by
Web.

The [grant checks](../README.md) use the event catalogue and a test installation.
OpenFGA applies local membership and permission changes.

## How to run or test it

Use the [grant test commands](../README.md#how-to-run-or-test-it) from the repository root.
