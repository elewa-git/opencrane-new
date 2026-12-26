# NATS cluster checks

Check what happens to confirmed writes when the event log loses a server.

## What it is responsible for

An acknowledgement is the receipt for a saved event. Compare each receipt
with the history left after a failure. Keep requests with no reply separate,
even when their events appear in the recovered log.

## Main files

[The checks](src/README.md) compare positions and identities.
[The examples](test/README.md) show which changes must fail.

## How it connects

[Leader loss](../../../libs/event-store/main/test/cluster-failover.test.ts)
and [loss of a majority](../../../libs/event-store/main/test/cluster-quorum.test.ts)
supply the events from disposable NATS servers. The checks use Node assertions.
They own no server, key or database.

## How to run or test it

Run `nice -n 10 npx vitest run tests/fixtures/nats/test` from the root.
Use the [Event Store tests](../../../libs/event-store/main/test/README.md)
for the checks that start real NATS peers.
