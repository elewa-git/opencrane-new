# Group directory contracts

Import the checks from `@opencrane/protocol-people-groups`.
Read `GroupRow` and `GroupCommand` from `@opencrane/protocol-people-groups/types`.
Import `groupRequestSchema` and `groupCommandSchema` from
`@opencrane/protocol-people-groups/commands`.
The [group routes](../../../../docs/api/groups.md) require a current owner or admin.
A valid reply never grants permission to a viewer.

## Reads

Use `membershipSourceSchema` from `@opencrane/events-people-membership` for
the same source values stored by the team events. The name check uses
`hasNoNul` from `@opencrane/events-fields` after the length and whitespace rules.

`groupRowSchema` checks one group, its members and their source. The local and
identity provider sources are distinct. The group id also identifies its payer.
`groupsResponseSchema` accepts `rows` for both the directory and a single group.
[Web](../../../../apps/web/state/people/groups/requests/groups-api.ts) separately
rejects multiple rows for a single requested group. Added reply fields are ignored.

A grant names the resource and the `use` or `acts_for` relation.
`conversationAccess` and `personalMemoryAccess` must both be false. The group
row describes membership only and cannot authorise a private read.

## Changes

`createGroupCommandSchema` accepts only `commandId`, `groupId` and `name`.
The trimmed name must contain 1 to 200 characters and no NUL character.
The Web form and command check both read the 200-character limit from
`maximumGroupNameLength`.
`addMemberCommandSchema` and `removeMemberCommandSchema` accept only
`commandId`, `memberId` and the matching `add` or `remove` action.
Identifiers use the [record check](../../../events/fields/src/ids.ts) from Events.

`groupRequestSchema(groupId)` checks the path and returns a validator for the raw body.
For creation, the path identifier
is `undefined` and the check supplies `GroupAction.Create`. For membership changes,
it verifies the path identifier separately. A second identifier in the body is
invalid even when it matches the path. `groupCommandSchema` checks the resulting
command with both fields present. [Request examples](test/group-command.test.ts)
show which substitutions must fail.

`groupReceiptSchema` confirms the append through `groupId`, `sequence` and
`changeId`. `groupChangeSchema` adds `projection.content` and `projection.iam`.
Both use the [progress check](../../record/receipts/README.robot.md#following-a-change).
Each can be `current` or `applying`. Web waits for both to be current and keeps
the original command identifier to check a lost reply.

## Verification

The [examples](test/groups.test.ts) check privacy, extra fields and commands.
The [request tests](../../../../apps/web/state/people/groups/requests/groups-api.spec.ts)
check pending changes and refusals. The [Server tests](../../../../apps/server/test/people/groups/groups.test.ts)
use disposable services for the real write and membership checks.
