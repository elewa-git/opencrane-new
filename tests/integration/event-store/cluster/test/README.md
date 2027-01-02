# Cluster integration suites

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Event store integration suites](../../README.md) › [Cluster resilience tests](../README.md) › Cluster integration suites

Guards against lost acknowledged events during leader failover, split-brain writes without
quorum, provisioning hangs, and unauthorised cluster routes.

## Main files

- [cluster-failover.test.ts](cluster-failover.test.ts) — Checks acknowledged event durability
  across leader loss, peer rejoin, and uncertain provisioning replies
- [cluster-quorum.test.ts](cluster-quorum.test.ts) — Verifies that writes fail without cluster
  quorum and that event history recovers unchanged
- [cluster-routes.test.ts](cluster-routes.test.ts) — Tests three-copy replication and strict
  TLS route certificate validation for peer connections
- [provision.test.ts](provision.test.ts) — Checks storage provisioning behaviour past read
  timeouts and at the five-second management bound

[Verification](../README.robot.md#verification)
