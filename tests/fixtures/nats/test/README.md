# Test the history checks

Keep the cluster tests sensitive to lost writes and false acknowledgements.

## What it is responsible for

Change one fact in a known history and check that the comparison fails.
Exercise unresolved commands both with and without a retained event.

## Main files

[The examples](failover-check.test.ts) cover lost, repeated, reordered and
changed records, including a missing final event.

## How it connects

Pass synthetic receipts to the [shared checks](../src/README.md).
These examples require only Node and Vitest.

## How to run or test it

Run `nice -n 10 npx vitest run tests/fixtures/nats/test` from the root.
