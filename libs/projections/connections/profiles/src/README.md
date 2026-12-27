# Profile index updates

The worker can rebuild this list from saved events without loading any keys.

## What it is responsible for

Save the identifiers needed to list a member's profiles on one tool server.

## Main files

[connection-profiles.ts](connection-profiles.ts) creates the table,
indexes the first valid creation and drops the table for a rebuild.

[Checkpoint](checkpoint.ts) gives the worker and the account reader the same
saved name for progress and rebuild checks.

## How it connects

[Connection records](../../../../events/connections/main/src/accounts.ts)
check the event. The [runner](../../../main/src/runner.ts) supplies the
transaction and the event position.

## How to run or test it

Use the [profile checks](../README.md#how-to-run-or-test-it).
