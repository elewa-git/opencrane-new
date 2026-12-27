# Order and receipt checks

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Access rule integration tests](../../README.md) › [Permission ordering tests](../README.md) › Order and receipt checks

These tests address the risk that delayed, malformed or repeated events leave members with the
wrong permissions.

## Main files

- [conversation-order.test.ts](conversation-order.test.ts) — Check delayed conversation
  creation, removal and explicit participant rights
- [member-fields.test.ts](member-fields.test.ts) — Check grantee validation, stream matching
  and receipt finality
- [receipts.test.ts](receipts.test.ts) — Check receipt compatibility and outage reporting
- [role-order.test.ts](role-order.test.ts) — Compare role appointments across saved order,
  delivery order and replay

[Verification](../README.robot.md#verification)
