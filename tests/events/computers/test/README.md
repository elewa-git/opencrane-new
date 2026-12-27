# Computer registry examples

Use these examples to check which records can pass replay.

## What it is responsible for

Keep old and current delegated turns readable. Check that refusals include
only the fields allowed on the view stream. Check saved website settings against the writer.

## Main files

- [Website settings](egress-domains.test.ts) checks domains, the actor and the installation.
- [Delegation](delegation.test.ts) checks starts, outcomes, writers and parent turns.
- [Control refusals](takeover-refused.test.ts) checks the registered stream and permitted fields.

## How it connects

The [event parser](../../../../libs/events/main/src/parse.ts) checks the writer and
record format. The tests compare the registry with the
[desktop checks](../../../../libs/events/computers/control/README.md).

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/computers/test`.
The [suite guide](../README.md) gives the type check.
