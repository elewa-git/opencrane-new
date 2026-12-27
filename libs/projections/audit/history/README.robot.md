# Audit history entries

[Audit history entries](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-audit-history/rebuild` | [src/audit-rebuild.ts](src/audit-rebuild.ts) |
| `@opencrane/projections-audit-history` | [src/audit.ts](src/audit.ts) |

## Contract

- `rebuildAuditProjection` replaces the metadata and checkpoint in one transaction and does not
  import effect reactions
- `checkedAuditLimit` supplies a default page size and rejects limits outside the permitted
  range before the audit table is queried
- `audit-record.logic.ts` leaves out private fields before a row is saved. `explain` works out the outcome
  for both the saved filter column and the row that readers see.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/audit/history
nice -n 10 npx vitest run libs/projections/audit/history/test
```
