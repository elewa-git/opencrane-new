# Owner list and change messages

Import `@opencrane/protocol-people-ownership` for the input and receipt
checks. Import `@opencrane/protocol-people-ownership/types` for the
[checked types](src/ownership.types.ts).

## List and commands

`GET /api/ownership` returns `current`, a list of owners, a non-negative
sequence, the viewer's member ID and role, and the `ready` flag.
Only an owner can submit a change. The role in the reply is for display.
[Server](../../../../apps/server/src/members/ownership-routes.ts) checks
the session, origin and membership before accepting a command.

`POST /api/ownership` takes a command ID and the expected sequence. Only
`transfer` takes a successor ID. `step_down` rejects that field. A caller
must read the list again when the expected sequence is stale.

## Saved changes

[Ownership](src/ownership.ts) checks each receipt’s data against the matching
[ownership event](../../../events/people/ownership/src/ownership.ts). A transfer names the
new owner and the person who appointed them. Older transfers omit
`awaitingConfirmation`. A step-down names only the person who stepped down.
The [command and receipt types](src/ownership.types.ts) preserve these distinctions.
[Receipt tests](test/ownership.test.ts) reject a transfer paired with step-down
data or a missing member.

Use the [same progress checks](../../record/receipts/README.robot.md#following-a-change)
as a group change. A saved reply has status `appended`. The optional `projection` field
reports whether the owner list (`content`) and permissions (`iam`) have
caught up. Neither flag confirms a pending appointment. If a reply is
lost, Web checks `GET /api/ownership/changes/:commandId` before deciding
what to display.
