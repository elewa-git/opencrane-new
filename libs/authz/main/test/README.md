# Permission tests

These checks catch permission changes that would expose a private resource or lock out its owner.

## What it is responsible for

Check that applying changes in order gives the expected access and that replay and recovery
preserve those decisions.

## Main files

- [Tool checks](mcp-position.test.ts) distinguish a concurrent call from a change to policy.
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
