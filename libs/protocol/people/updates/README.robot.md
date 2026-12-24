# Members topic

Read the [package guide](README.md) first. Import `subscribeSchema`,
`memberStateSchema` and `realtimeMessageSchema` from `@opencrane/protocol-people-updates`.
Import `RealtimeMessage` as a type from `@opencrane/protocol-people-updates/types`.

## Version and cursor

The request uses `type: subscribe`, `topic: members` and `since`. A first
request can omit `generation`. A returning reader sends the generation from
its last reply. All positions and generations are non-negative safe integers.
Values refer to the event log, so gaps between member changes are normal.

Every reply has `version: 1`, `topic: members`, `position` and `generation`.
The generation identifies the current version of the projected directory.

- `member` carries the member ID, email, nullable display name, role and status.
  Roles are `owner`, `admin` and `member`. Statuses are `invited`, `joined` and `removed`.
- `ready` says that the reader has caught up.
- `resync` asks the reader to reconnect from position zero after a repair.
- `refused` ends delivery when access is denied.

All shapes reject extra fields. A client cannot choose a silo in the subscription.

## Access and delivery

[Server](../../../../apps/server/README.robot.md#members-realtime-and-shutdown)
owns `/ws` and checks active membership and admin access. The
[shared socket checks](../../main/src/messages.ts) recognise these messages
alongside other requests and replies. A valid request alone grants no access.

[Directory tests](test/member-updates.test.ts) check the cursor and member fields.
[Combined socket tests](../../main/test/realtime.test.ts) check both directions.
[Server tests](../../../../apps/server/test/realtime-guards.test.ts) cover access
during delivery.
