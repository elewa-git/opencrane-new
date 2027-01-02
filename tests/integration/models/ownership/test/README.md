# Ownership through change

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Ownership and membership checks](../README.md) › Ownership through change

These tests address the risk that overlapping or replayed events give control or access to the
wrong person.

## Main files

- [current-admission.test.ts](current-admission.test.ts) — Compare admission state as events
  arrive and limit reads of long histories to the tail
- [grants-backfill.test.ts](grants-backfill.test.ts) — Check that backfilled grants respect
  removals, revocations and onboarding
- [members.test.ts](members.test.ts) — Exercise the member setup helper with named people and
  optional permissions
- [ownership-confirmation.test.ts](ownership-confirmation.test.ts) — Interrupt ownership
  confirmation with removals, role changes and mismatched requests
- [ownership-migration.test.ts](ownership-migration.test.ts) — Run the original owner migration
  against concurrent writes and its time limit

[Verification](../README.robot.md#verification)
