# Updating the side conversation index

A request can be waiting for confirmation or stopped after a failed attempt.

## What it is responsible for

Remember which saved event to check before resuming an unfinished request.

## Main files

[Child requests](child-requests.ts) prepares the table and applies requests,
failures, retries and activations in the order the worker reads them.

## How it connects

[Event definitions](../../../../events/conversations/children/README.md)
check the writer and references. The [runner](../../../main/src/runner.ts)
supplies the transaction and position for each change.

## How to run or test it

Follow the [database test instructions](../README.md#how-to-run-or-test-it).
