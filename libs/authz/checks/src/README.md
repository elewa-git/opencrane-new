# Access check source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Access checks at the moment of action](../README.md) › Access check source

Start with the main authority file, because it holds the permission checks and the protection
against stale writes.

## Main files

- [models](models/README.md) — Describes the answers and positions passed between checks
- [authority.ts](authority.ts) — Checks access at the relevant stream positions
- [access-changes.ts](access-changes.ts) — Decides which new events change access
- [applied-receipts.ts](applied-receipts.ts) — Requires the permission service to have caught up
- [authority-deadline.ts](authority-deadline.ts) — Sets how long each kind of check stays valid
- [permission-refusals.ts](permission-refusals.ts) — Tells a refusal from a failed permission
  service
- [member-state-types.ts](member-state-types.ts) — Lists the event types that make up a
  member's state

[Verification](../README.robot.md#verification)
