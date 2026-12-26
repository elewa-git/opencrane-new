# Child conversation examples

These tests submit saved records and deliberately malformed versions of the same records.

## What it is responsible for

Check the registry's handling of requesters, source positions and retry limits.
The [domain library](../../../../libs/events/conversations/children/README.md) owns the rules.

## Main files

- [Request](child-request.test.ts) checks parent joins and spending bounds.
- [Failure](child-start-failed.test.ts) checks the writer, stage and reason.
- [Retry](child-retry.test.ts) checks the requester's retry against the recorded failure.
- [Activation](child-activation.test.ts) checks when the child was ready to receive input.
- [Shared child](shared-child.test.ts) checks origins, invitations and older private records.

## How it connects

The tests use the same public event parser as replay and examples with independent
wire values. They never load application code.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/children/test`.
The [suite guide](../README.md) gives the type check.
