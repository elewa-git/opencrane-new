# Giving a Computer its first private input

Check the final decision to send a private Memory block with a signed turn
credential. The block may be used once, even when the connection drops.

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

The [initial delivery tests](../README.md) prepare the facts. These tests then
ask Server for a credential, observe what reaches the Computer and reread the
turn to check that the input cannot be used twice.

## How to run or test it

Use the [Server test services](../../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery/initial/release
```
