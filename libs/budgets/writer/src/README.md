# Saving a spending decision

A writer tracks one silo and the last budget event applied by its caller.

## What it is responsible for

Check a conditional append and recover an interrupted write without
charging a second time. The caller supplies the decision and the lease.

## Main files

[budget-writer.ts](budget-writer.ts) keeps pending writes, checks their
outcomes and limits the time available to repeat an access check.

[The append callback](budget-writer.types.ts) restricts the changes a
budget operation can ask the writer to record.

[The settlement handler](settlement-handler.ts) sends the saved event ID to the writer.
It carries the permit ID for a charge or the stream name for a lost Computer.
Installed workers use the original URL. Tests also check delivery with
[separate certificates](../../commands/src/README.md) for the two services.

[The receiver](settlement.ts) checks the body before passing a reference to the
[writer operations](settlement.types.ts). The application owns the listening socket.

## How it connects

The [event store](../../../event-store/main/README.md) supplies saved
events. The [budget actor](../../../models/main/src/budgets/actor.ts)
applies them to spending limits, holds and charges.

## How to run or test it

Follow the [writer test instructions](../README.md#how-to-run-or-test-it)
for recovery and deadline checks.
