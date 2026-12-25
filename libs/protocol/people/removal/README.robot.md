# Member removal request fields

Read the [package guide](README.md) first.
Import `memberRemovalCommandSchema` from `@opencrane/protocol-people-removal`
and `MemberRemovalCommand` from `@opencrane/protocol-people-removal/types`.

## Reviewed request

Accept only these fields.

- `commandId` follows the [record ID rules](../../../events/fields/src/ids.ts).
- `expectedSequence` is the reviewed membership position, a non-negative safe integer.
- `reviewRevision` contains exactly 64 lower-case hexadecimal digits.

[Web](../../../../apps/web/state/people/members/members-api.ts) puts the member
ID in the request path. An extra field in the body invalidates the command.

## Replay and access

[People](../../../people/main/src/membership/removal.ts) checks permission
and recovers an existing result for an exact retry. For a new request,
it checks the member's position, the review and current access before
appending a removal event. Validation alone never grants permission.

The [examples](test/member-removal.test.ts) check the inferred type, revision,
position, command ID and extra fields.
