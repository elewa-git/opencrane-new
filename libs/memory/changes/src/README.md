# Checking a Memory write

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Memory changes](../README.md) › Checking a Memory write

**Changing a remembered fact**

Reserve a place for the request → **Check and save the change** → Return or recover the receipt

A member may correct or forget a fact, lose the reply and try again. This source folder
contains the commands that check and save each change, along with the code that finds the
earlier result. That lets a retry return to the original command.

## What it is responsible for

Check who can change a fact, save the change and find the original command
when a person or assistant retries.

## Main files

- [commands.ts](commands.ts) saves a new fact once.
- [save-input.logic.ts](save-input.logic.ts) checks a new fact, its sources and its dependencies.
- [save-receipt.logic.ts](save-receipt.logic.ts) returns the receipt for a saved fact.
- [command-status.procedure.ts](command-status.procedure.ts) reports what became of an earlier command.
- [recovery.ts](recovery.ts) checks interrupted writes without repeating a command.
- [commands.types.ts](commands.types.ts) keeps each command tied to its requester, revision and deadline.
- [correct.ts](correct.ts) replaces the current revision and keeps its sources.
- [correction-target.procedure-step.ts](correction-target.procedure-step.ts) finds the fact to correct.
- [correction-record.logic.ts](correction-record.logic.ts) prepares the correction event and matches retries.
- [forget.ts](forget.ts) hides a fact.
- [forget-target.procedure-step.ts](forget-target.procedure-step.ts) confirms the revision that the requester reviewed.
- [change-receipt.logic.ts](change-receipt.logic.ts) reads the outcome of a correction or deletion.
- [agent-change-receipt.procedure.ts](agent-change-receipt.procedure.ts) finds the result for an assistant.

## How it connects

[Server](../../../../apps/server/src/memory/README.md) supplies the requester,
scope, event store and private directory. [Change access](../../change-access/README.md)
checks who supplied a source and rechecks the authority to correct or hide a fact.
[Write admission](../../write-admission/README.md) handles the queue and input checks.
[Tool writes](../../tool-writes/README.md) uses the same save command for an assistant.
[Command recovery](../../command-recovery/README.md) finds earlier attempts.

### Business logic

- A correction replaces the current revision and keeps its sources, while forgetting hides
  the fact.

<details>
<summary>Technical details</summary>

The [changes package](../README.md) checks a write and helps recover its result.

</details>

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) for the queue
and for commands that need a real event store.
