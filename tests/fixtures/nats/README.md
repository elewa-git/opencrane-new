# NATS cluster checks

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › NATS cluster checks

**Testing recovery of the event log**

Save events with receipts → **Lose one or more servers** → Compare receipts with history

Once the event log confirms that an event was saved, that event should survive the loss of a
server. These checks compare receipts from before a failure with the history left
afterwards. A mismatch could mean that confirmed work was lost or altered. Requests without
a reply stay separate, even if their events appear later.

## What it is responsible for

An acknowledgement is the receipt for a saved event. Compare each receipt
with the history left after a failure. Keep requests with no reply separate,
even when their events appear in the recovered log.

## Main files

[The checks](src/README.md) compare positions and identities.
[The examples](test/README.md) show which changes must fail.

## How it connects

Event Store tests cause the failures on disposable servers and pass the resulting records to
these checks.

[Leader loss](../../integration/event-store/cluster/test/cluster-failover.test.ts)
and [loss of a majority](../../integration/event-store/cluster/test/cluster-quorum.test.ts)
supply the events from disposable NATS servers. The checks use Node assertions.
They own no server, key or database.

## How to run or test it

Run `nice -n 10 npx vitest run tests/fixtures/nats/test` from the root.
Use the [Event Store tests](../../integration/event-store/README.md)
for the checks that start real NATS peers.
