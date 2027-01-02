# Assistant write handler

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Saving a fact for an assistant](../README.md) › Assistant write handler

**Remembering a preference during a private chat**

Server receives the request → **Check, save and check again** → Server returns the receipt

An assistant may try to save something its user has just said, such as a preferred meeting
time. The private turn can end before that save finishes. This handler checks the turn
before saving and again before releasing the result, so a reply is not returned after
permission has ended.

## What it is responsible for

Keep the command and the receipt bound to the same assistant request.
The command handler owns storage and retries.

## Main files

- [Remember](remember.ts) checks the turn, calls the save command and confirms permission again.
- [Receipt types](tool-receipts.types.ts) use the actual command results for the tool reply.

## How it connects

Server calls the handler, which relies on the normal Memory command for storage and retries.

[Agent evidence](../../agent-evidence/README.md) verifies the revisions
and the turn. [Memory changes](../../changes/README.md) records the fact.
[Server](../../../../apps/server/src/memory/README.md) owns the connection.

### Business logic

- A save starts only after the turn and its supporting revisions pass their checks.
- If permission ends during the save, the result is withheld even though the fact may
  already be stored.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
