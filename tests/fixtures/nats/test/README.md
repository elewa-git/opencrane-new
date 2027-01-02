# Test the history checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [NATS cluster checks](../README.md) › Test the history checks

**Checking that saved events survive a server failure**

Record receipts for saved events → **Test the history checks** → Compare real receipts after a server loss

When the event log loses a server, a comparison of receipts and surviving history shows
whether any confirmed event has gone missing. That comparison is only useful if it notices
damage. These examples take a known history, change one fact, such as removing the final
event, and confirm that the comparison fails.

## What it is responsible for

Change one fact in a known history and check that the comparison fails.
Exercise unresolved commands both with and without a retained event.

## Main files

[The examples](failover-check.test.ts) cover lost, repeated, reordered and
changed records, including a missing final event.

## How it connects

The examples pass made-up receipts to the same shared checks that the cluster tests use, so
they run without a cluster and say nothing about how a real one behaves.

Pass synthetic receipts to the [shared checks](../src/README.md).
These examples require only Node and Vitest.

### Business logic

- A failure here means the checks could overlook a lost, repeated, reordered or changed
  event, so a passing cluster result could not be trusted.
- Requests that never received a reply are tried both with and without a saved event,
  because a missing reply does not show whether the event was kept.

## How to run or test it

Run `nice -n 10 npx vitest run tests/fixtures/nats/test` from the root.
