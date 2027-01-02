# Membership and migration helpers

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Model Membership and Ownership Fixtures](../README.md) › Membership and migration helpers

Controlled write contention catches race conditions where an ownership migration could ignore
or overwrite newly joined members.

## Main files

- [members.ts](members.ts) — Record test membership events and prepare the local projection
  database
- [ownership-migration.ts](ownership-migration.ts) — Seed owners and inject competing log
  writes to invalidate expected migration positions

[Verification](../README.robot.md#verification)
