# Broker identity security tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Event Store](../../../README.md) › [NATS event store access](../../README.md) › [NATS identities and certificates](../README.md) › Broker identity security tests

Local broker tests guard against broken role isolation, accepted forged credentials and
unintended management access on the broker.

## Main files

- [security.test.ts](security.test.ts) — Exercise real broker permission refusals, silo-scoped
  conditional appends and TLS identity rejection on an isolated fixture

[Verification](../README.robot.md#verification)
