# Charge review source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Charge review and resolution](../README.md) › Charge review source

Start with the reconciliation logic because it joins the reservation, provider reports and
resolution for each charge.

## Main files

- [effect-access.ts](effect-access.ts) — Check current access around charge reads and
  resolutions
- [effect-access.types.ts](effect-access.types.ts) — Define the member and silo details shared
  by access checks
- [reconciliation.ts](reconciliation.ts) — Read charge evidence and record resolutions
- [effect-resolution.logic.ts](effect-resolution.logic.ts) — Check a proposed resolution and read back its
  receipt
- [effect-status.logic.ts](effect-status.logic.ts) — Combine a call with its provider reports

[Verification](../README.robot.md#verification)
