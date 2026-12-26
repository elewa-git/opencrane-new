# Checking and retrying a Memory command

Check the facts an assistant saw and find the saved change after a missing reply.

## What it is responsible for

Keep a person's command separate from an agent's command with the same id.
Check the remaining events within the original deadline. Refuse damaged
recovery files before deciding whether it is safe to retry.

## Main files

- [change-authority.test.ts](change-authority.test.ts) distinguishes an access
  refusal from a service outage.
- [command-input.test.ts](command-input.test.ts) checks both request readers and
  direct commands. It verifies that the command receives the validator’s result.
- [command-history.test.ts](command-history.test.ts) checks event positions,
  requesters, silo boundaries and the command reference.
- [evidence.test.ts](evidence.test.ts) matches the turn and every fact the
  assistant saw before a save, correction or deletion.
- [journal.test.ts](journal.test.ts) checks the values written by earlier
  versions and the result of reading incomplete files.

## How it connects

The tests supply saved event envelopes and a temporary private directory.
[Server tests](../../../../apps/server/test/memory/README.md) also cover
recovery with the event store and database running.

## How to run or test it

Run from the repository root. These tests do not start any services.

```sh
nice -n 10 npm test -- libs/memory/changes/test
```
