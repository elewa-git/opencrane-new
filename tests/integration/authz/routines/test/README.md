# Routine ownership and guard checks

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Access rule integration tests](../../README.md) › [Routine access tests](../README.md) › Routine ownership and guard checks

These tests address the risk that missing history, stale permissions or delayed jobs grant
access to the wrong person.

## Main files

- [routine-guards.test.ts](routine-guards.test.ts) — Check refusals for missing, slow,
  mismatched or legacy history
- [routine-model.test.ts](routine-model.test.ts) — Check that the OpenFGA model requires
  membership and ownership
- [routine-order.test.ts](routine-order.test.ts) — Check retired ownership across delivery
  order and replay
- [routines.test.ts](routines.test.ts) — Check owner and admin access, transfers, retirement
  and binding validation

[Verification](../README.robot.md#verification)
