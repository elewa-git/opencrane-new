# Giving a Computer its first private input

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Server](../../../../../README.md) › [Server request and recovery tests](../../../../README.md) › [Memory request fixtures](../../../README.md) › [Changes made through Memory tools](../../README.md) › [Preparing private Memory for a turn](../README.md) › Giving a Computer its first private input

**Starting a private assistant turn**

Prepare the selected facts → **Release the private input once** → Continue the conversation

The first private input gives a Computer the facts it needs, together with a signed
credential for the turn. Server may use that input only once, even if the connection drops.
A failure in these tests could mean that facts are sent twice, that another person’s facts
are included or that a late loss of access goes unnoticed.

## What it is responsible for

Send only the selected person’s facts, keep the complete reply within
its byte limit and refuse a late change to access or a loaded fact.

## Main files

- [Contents](contents.test.ts) checks escaping, isolation and the size of the block.
- [Release](release.test.ts) checks delayed replies, revocations and when a
  failed request can still be retried.
- [Credentials](credentials.test.ts) covers signing, account limits, the first
  turn, reconnects and work without Memory.
- [Follow-up](follow-up.test.ts) covers browser reloads and later file replies
  on a conversation that has already loaded Memory.

## How it connects

After the earlier checks have prepared the facts, these tests request a credential, observe
what reaches the Computer and reread the turn.

The [initial delivery tests](../README.md) prepare the facts. These tests then
ask Server for a credential, observe what reaches the Computer and reread the
turn to check that the input cannot be used twice.

## How to run or test it

Use the [Server test services](../../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery/initial/release
```
