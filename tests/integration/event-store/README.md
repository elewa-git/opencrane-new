# Event store integration suites

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Integration tests](../README.md) › Event store integration suites

**Checking event store behaviour against local NATS fixtures**

Change event store or recovery code → **Run local NATS integration suites** → Review failures before shipping changes

Maintainers working on storage, event contracts, or recovery tools need proof that writes,
cluster routing, and backups hold up against real local JetStream servers. Without these
checks, concurrency, failover, or restore defects could corrupt stored history or leave backups
unusable.

## Where it fits

Engineers run these local suites through Vitest against temporary NATS fixtures, with no
production code depending on them. Test output reports failing assertions so teams can fix
storage regressions before release.

## Packages

- [Event store write tests](writes/README.md)
- [Cluster resilience tests](cluster/README.md)
- [Backup and recovery tests](recovery/README.md)
