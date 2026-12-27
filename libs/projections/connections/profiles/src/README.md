# Profile index updates

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Connection projections](../../README.md) › [Personal connection profiles](../README.md) › Profile index updates

**Choosing a saved tool account**

Read a saved connection → **Store its first position** → Read the profile list

A member's list of tool accounts may need to be rebuilt from saved history. This code
recreates it using only the identifiers needed for the list. No account keys are loaded
along the way.

## What it is responsible for

Save the identifiers needed to list a member's profiles on one tool server.

## Main files

[connection-profiles.ts](connection-profiles.ts) creates the table,
indexes the first valid creation and drops the table for a rebuild.

[Checkpoint](checkpoint.ts) gives the worker and the account reader the same
saved name for progress and rebuild checks.

## How it connects

The background worker supplies each saved event and its position. The account reader looks
at the same progress record to notice when the list has been rebuilt.

[Connection records](../../../../events/connections/main/src/accounts.ts)
check the event. The [runner](../../../main/src/runner.ts) supplies the
transaction and the event position.

### Business logic

- Only the first valid creation of a profile sets its place in the list.
- A rebuild drops the existing table before the saved events are read again.

## How to run or test it

Use the [profile checks](../README.md#how-to-run-or-test-it).
