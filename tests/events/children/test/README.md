# Child conversation examples

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Event registry tests](../../README.md) › [Child conversation registry tests](../README.md) › Child conversation examples

**Starting a child conversation**

Record the child request → **Test valid and altered records** → Replay the child's history

When someone starts a child conversation, its history must stay readable through refusals,
retries and invitations. These examples pair good records with deliberately damaged
versions. A failure could mean that a retry naming the wrong person is accepted, that a
spending limit is missed or that an older private conversation is misread.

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

The examples go through the same public event parser that replay uses, while the child
conversation library remains the owner of the rules.

The tests use the same public event parser as replay and examples with independent
wire values. They never load application code.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/children/test`.
The [suite guide](../README.md) gives the type check.
