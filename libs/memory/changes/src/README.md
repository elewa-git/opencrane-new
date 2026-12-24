# Checking a Memory write

The [changes package](../README.md) checks a write and helps recover its result.

## What it is responsible for

Check who can change a fact, save the change and find the original command
when a person or assistant retries.

## Main files

- [Cleanup](cleanup/README.md) checks that old keys and search results are gone after a change.
- [watch-revisions.ts](watch-revisions.ts) checks changes to facts already used by a turn.
- [Agent writes](agent/README.md) checks the turn and the facts an assistant used.
- [commands.ts](commands.ts) saves facts, checks receipts and recovers unfinished writes.
- [commands.types.ts](commands.types.ts) ties an assistant save to its turn and access deadline.
- [command-input.ts](command-input.ts) checks a path or body with the command’s validator.
- [command-input.types.ts](command-input.types.ts) lets Server wait for permission
  before reading a body. A private tool can supply its value directly.
- [correct.ts](correct.ts) replaces the current revision and keeps its sources.
- [forget.ts](forget.ts) hides a fact and reads the outcome of a correction or deletion.
- [Maintenance](maintenance/README.md) checks settings, prepares one night and reads earlier choices.
- [admission.ts](admission.ts) reserves and releases one place in the write queue.
- [sources.ts](sources.ts) checks a member's statement or a source message.
- [change-authority.ts](change-authority.ts) confirms access for corrections and deletions.
- [command-history.ts](command-history.ts) finds the original command in a scope.
- [command-history.types.ts](command-history.types.ts) limits the reader to one silo and its store.
- [change-authority.types.ts](change-authority.types.ts) describes the two final access checks.
- [tool-receipts.types.ts](tool-receipts.types.ts) describes what an assistant can learn after a write.
- [journal.ts](journal.ts) tracks attempts that still need checking.

## How it connects

[Server](../../../../apps/server/src/memory/README.md) supplies the requester,
scope, event store and private directory. [History](../../history/README.md)
checks source messages against current conversation access.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) for the queue
and for commands that need a real event store.
