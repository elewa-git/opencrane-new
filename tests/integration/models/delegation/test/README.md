# Delegation replay

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Delegated task history checks](../README.md) › Delegation replay

These tests address the risk of losing the link between tasks and costs, or treating old
records as fresh authority.

## Main files

- [delegation.test.ts](delegation.test.ts) — Check that legacy replay and recorded native tasks
  carry no call authority
- [delegations.test.ts](delegations.test.ts) — Rebuild nested tasks, final outcomes and
  spending from saved events
- [descendant-admission.test.ts](descendant-admission.test.ts) — Prevent delegated descendants
  from exceeding count, depth or scope limits across competing replicas
- [shared-descendant-admission.test.ts](shared-descendant-admission.test.ts) — Keep shared chat
  descendants within the root's payer, scope and access limits

[Verification](../README.robot.md#verification)
