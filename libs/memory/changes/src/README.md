# Checking a Memory write

The [changes package](../README.md) checks a write and helps recover its result.

## What it is responsible for

Check who can change a fact, save the change and find the original command
when a person or assistant retries.

## Main files

- [Cleanup](cleanup/README.md) checks that old keys and search results are gone after a change.
- [watch-revisions.ts](watch-revisions.ts) checks changes to facts already used by a turn.
- [Agent writes](agent/README.md) saves a new fact on behalf of an assistant.
  [Evidence](../../agent-evidence/README.md) checks the original turn and supporting facts.
- [commands.ts](commands.ts) saves facts, checks receipts and recovers unfinished writes.
- [commands.types.ts](commands.types.ts) ties an assistant save to its turn and access deadline.
- [correct.ts](correct.ts) replaces the current revision and keeps its sources.
- [forget.ts](forget.ts) hides a fact and reads the outcome of a correction or deletion.
- [Maintenance](maintenance/README.md) checks settings, prepares one night and reads earlier choices.
- [tool-receipts.types.ts](tool-receipts.types.ts) describes what an assistant can learn after a write.

## How it connects

[Server](../../../../apps/server/src/memory/README.md) supplies the requester,
scope, event store and private directory. [Change access](../../change-access/README.md)
checks who supplied a source and rechecks the authority to correct or hide a fact.
[Write admission](../../write-admission/README.md) handles the queue and input checks.
[Command recovery](../../command-recovery/README.md) finds earlier attempts.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) for the queue
and for commands that need a real event store.
