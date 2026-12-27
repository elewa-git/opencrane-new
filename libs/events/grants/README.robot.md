# Resource grant records

## Memory access

Import `readFacts` and `writeFacts` from [`@opencrane/events-grants/changes`](src/changes.ts)
to identify the `memory_read` and `memory_write` resources. Both use the saved
scope id. Each permission has its own grants and revocations.

## Earlier grant and team receipts

Use `legacyIdentifierTextSchema` from `@opencrane/events-grants/legacy-identifier`
only for existing readers that looked up a saved identifier with `String`.
The [compatibility cases](../../../tests/events/people/test/ids.test.ts) cover missing values, numbers
and objects. Keep the normal event schemas for new records.

## Grant and revocation fields

Import `grantGivenDataSchema` and `grantRevokedDataSchema` from
`@opencrane/events-grants`. Both [schemas](src/grants.ts) require
`resourceType`, `resourceId` and `granteeId` to pass the
[identifier check](../fields/src/fields.ts). Both reject extra keys.

- `grant.given` requires `grantedBy` and `granteeKind`.
- `grant.revoked` requires `revokedBy`. The optional `granteeKind` can be
  absent in earlier records. A missing kind stays absent.

Import `GranteeKind` and `granteeKindSchema` from
`@opencrane/events-grants/recipients` when checking only the [recipient](src/recipients.ts).
Both records accept `member`, `team` or `assistant` when the kind is supplied.
The [registry tests](../../../tests/events/contracts/test/registry.test.ts) exercise each kind,
a missing kind and an invalid one.

Use `GrantSource` and `grantSourceSchema` from the same module for a
[member access review](../../protocol/people/inventory/README.md) or the model editor.
A source can be `direct`, `group` or `assistant`. A group is reported as `group`
here even though the recorded grant identifies its recipient as `team`.

## Receipts and saved grant states

Use `GrantAction` and `grantActionSchema` from `@opencrane/events-grants/changes`
for a requested change, either `grant` or `revoke`. A request needs a separate
receipt to show which operation was recorded.

Import `GrantEventType` and `grantEventTypeSchema` from
`@opencrane/events-grants/changes` for the recorded operation, either
`grant.given` or `grant.revoked`. Use `GrantState` and `grantStateSchema`
from the same [module](src/changes.ts) for the latest recorded state,
either `granted` or `revoked`. The [Protocol examples](../../protocol/models/access/test/model-access.test.ts)
cover both sets of values.

Import `GrantRecipientKind` and `RecordedGrantState` from
`@opencrane/events-grants/types` for the [types](src/grants.types.ts)
used when replaying grants.

## Permission checks

Validate the record against the expected silo, resource and recipient
before using it to check access. The schemas check field shapes only.
See the [access reader](../../tools/catalogue/access/src/access-reads.ts)
for the checks on a saved integration grant.
