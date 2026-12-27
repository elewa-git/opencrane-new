# Access check source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Access checks at the moment of action](../README.md) › Access check source

Start with the main authority file, because it holds the permission checks and the protection
against stale writes.

## Main files

- [authority.ts](authority.ts) — Checks access at the relevant stream positions and sets Memory
  deadlines
- [member-state-types.ts](member-state-types.ts) — Lists the event types that make up a
  member's state

[Verification](../README.robot.md#verification)
