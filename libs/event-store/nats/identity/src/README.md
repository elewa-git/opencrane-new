# Role and certificate helpers

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Event Store](../../../README.md) › [NATS event store access](../../README.md) › [NATS identities and certificates](../README.md) › Role and certificate helpers

Open the certificates module first for credential setup and key validation, or read the budget
role module for single-silo role separation.

## Main files

- [budget-role.ts](budget-role.ts) — Build isolated single-silo writer and administrator role
  configuration without mutating a broker
- [certificates.ts](certificates.ts) — Validate public user NKeys and issue a fresh CA with
  short-lived TLS credentials

[Verification](../README.robot.md#verification)
