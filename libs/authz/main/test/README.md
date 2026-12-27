# Permission tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Authz (permissions)](../README.md) › Permission tests

**Verifying permission behaviour**

Start test services → **Run permission suite** → Confirm safe access decisions

Applying permission changes in the wrong order could expose a private resource or lock out
its owner. The projection test checks the permission model and how saved changes are applied
to it. A failure can reveal a code change that would give access to the wrong person or
refuse the right one.

## What it is responsible for

Check that applying changes in order gives the expected access and that replay and recovery
preserve those decisions.

## Main files

- [`projection.test.ts`](projection.test.ts) checks the permission model and its application.

Related tests are kept in these packages.

- [Turn access](../../turns/test/turn-binding-check.test.ts) rejects a closed turn or a changed start.
- [Grant receipts](../../grants/test/decision-grants.test.ts) check saved identifiers and earlier team membership.
- [Event order](../../../../tests/integration/authz/order/README.md) covers role changes, receipts and
  [permission fields](../../../../tests/integration/authz/order/test/member-fields.test.ts) checked before another write.
- [Routines](../../../../tests/integration/authz/routines/README.md) covers routine access and tests
  [membership and ownership](../../../../tests/integration/authz/routines/test/routine-model.test.ts) directly in OpenFGA.

## How it connects

The projection test exercises the [implementation](../src/README.md). The [permission
rules](../model/README.md) remain the source of access policy. The
[test fixtures](../../../../tests/fixtures/authz/README.md) prepare the services it needs,
and the [package guide](../README.md#how-to-run-or-test-it) gives the requirements.

See the [authz guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/authz/main/test/projection.test.ts
```
