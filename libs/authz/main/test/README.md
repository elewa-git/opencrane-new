# Permission tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Authz (permissions)](../README.md) › Permission tests

**Verifying permission behaviour**

Start test services → **Run permission suite** → Confirm safe access decisions

Applying permission changes in the wrong order could expose a private resource or lock out
its owner. These tests cover closed or altered turns, grant receipts, the order of role
changes, and routine membership and ownership. They also check that replaying saved changes
and recovering give the same access decisions. A failure can reveal a code change that would
give access to the wrong person or refuse the right one.

## What it is responsible for

Check that applying changes in order gives the expected access and that replay and recovery
preserve those decisions.

## Main files

- [Turn access](turn-binding-check.test.ts) rejects a closed turn or a changed start.
- [Permission fields](member-fields.test.ts) check a grant and its receipt before another write.
- [Grant receipts](decision-grants.test.ts) check saved identifiers and earlier team membership.
- [`projection.test.ts`](projection.test.ts) checks the permission model and its application.
- [`role-order.test.ts`](role-order.test.ts) covers ordering of role changes.
- [`routine-model.test.ts`](routine-model.test.ts) tests membership and ownership directly in OpenFGA.
- [`services.ts`](services.ts) prepares the services used during tests.

## How it connects

These checks exercise the [implementation](../src/README.md). The [permission
rules](../model/README.md) remain the source of access policy. The integration checks need the
services described in the package guide.

See the [authz guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/authz/main/test/routine-model.test.ts
```
