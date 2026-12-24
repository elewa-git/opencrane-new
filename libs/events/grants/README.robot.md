# Resource grant records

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
The [registry tests](../main/test/registry.test.ts) exercise each kind,
a missing kind and an invalid one.

## Permission checks

Validate the record against the expected silo, resource and recipient
before using it to check access. The schemas check field shapes only.
See the [access reader](../../tools/catalogue/src/policy/access-reads.ts)
for the checks on a saved integration grant.
