# Registration examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Tool connection registration](../README.md) › Registration examples

**Connecting a personal tool account**

Set a fixed tool policy → **Test which tools may identify members** → Check the returned account

An account check should never change a member's data or cost them money. These examples show
which reviewed tools may identify an account and which must be turned away. A failure could
mean that an unpublished, unreviewed, paid or writable tool is being accepted, or that a
valid one is being refused.

## What it is responsible for

Keep unpublished, unreviewed, paid and writable tools out of the identity check.

## Main files

[Identity tests](identity.test.ts) cover the selected tool, its registered
address and the account returned after verification.
[Server tests](server.test.ts) check the saved address, installation and
review revision for a personal or company account.

## How it connects

Developers run the examples without a real server or key. A fixed tool policy makes sure
another refusal cannot hide a missing identity check.

Supply a fixed [policy](../../../review/src/choices.ts) so a projection refusal
cannot hide a missing [identity check](../src/identity.ts).
No upstream server or key is needed.

### Business logic

- Personal and company accounts are both checked against the saved address, installation and
  review revision.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/registration/test`
from the repository root.
