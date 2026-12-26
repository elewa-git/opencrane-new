# Assistant write handler

Check the private turn before saving a fact and before returning the result.

## What it is responsible for

Keep the command and the receipt bound to the same assistant request.
The command handler owns storage and retries.

## Main files

- [Remember](remember.ts) checks the turn, calls the save command and confirms permission again.
- [Receipt types](tool-receipts.types.ts) use the actual command results for the tool reply.

## How it connects

[Agent evidence](../../agent-evidence/README.md) verifies the revisions
and the turn. [Memory changes](../../changes/README.md) records the fact.
[Server](../../../../apps/server/src/memory/README.md) owns the connection.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
