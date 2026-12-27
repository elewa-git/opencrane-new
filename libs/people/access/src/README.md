# Access check sources

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [People and access](../../README.md) › [Member and group access](../README.md) › Access check sources

Start with the member authority check because it shows how saved roles and applied permissions
are combined.

## Main files

- [initial-joins.ts](initial-joins.ts) — Start original participants' joins at the saved
  creation event
- [member-authority.ts](member-authority.ts) — Check a member's saved role and current
  permission
- [member-authority.types.ts](member-authority.types.ts) — Define permission names, membership
  evidence and check options
- [paying-group.ts](paying-group.ts) — Confirm group membership and spending authority
- [shared-admission-access.ts](shared-admission-access.ts) — Check access inherited from a
  parent chat

[Verification](../README.robot.md#verification)
