# Event storage tests

A lost acknowledgement can leave a caller unsure whether the log accepted a change. These checks
exercise that case alongside normal writes and recovery.

## What it is responsible for

Test duplicate detection, ambiguous writes and recovery when a server in the cluster goes away.

## Main files

- [`append-outcomes.test.ts`](append-outcomes.test.ts) checks how uncertain and duplicate writes are reported.
- [Clock checks](clock.test.ts) keep the short duplicate window used in
  [account recovery tests](../../../models/main/test/README.robot.md#oauth-recovery-tests-under-load)
  on a separate broker.
- [Fixture settings](fixture/README.md) select the clock, test certificates and optional
  identities for Budget and offline restore.
- [Permission tests](security.test.ts) verify broker refusals for unrelated writes and
  restore requests. They check which replies reach a subscriber that asks for every inbox.
- [Shared history checks](../../../../tests/fixtures/nats/README.md) compare saved receipts
  after losing the leader or a majority of the cluster.
- [`cluster-fixture.ts`](cluster-fixture.ts) sets up a NATS cluster for tests.
- [`cluster-failover.test.ts`](cluster-failover.test.ts) covers loss of a cluster member.
- [`event-restore.test.ts`](event-restore.test.ts) checks recovery from a saved copy.

## How it connects

These checks exercise the [implementation](../src/README.md). The cluster checks use the service
setup described in the package guide. The [event tests](../../../events/main/test/README.md) check the
record contents separately.

See the [event-store guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/event-store/main/test/append-outcomes.test.ts
```
