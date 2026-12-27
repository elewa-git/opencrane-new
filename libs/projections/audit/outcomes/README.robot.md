# Audit outcomes

[Audit outcomes](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-audit-outcomes/maintenance` | [src/audit-maintenance.ts](src/audit-maintenance.ts) |
| `@opencrane/projections-audit-outcomes` | [src/audit-outcomes.ts](src/audit-outcomes.ts) |

## Contract

- `readAuditOwnershipConfirmation` finds only the confirmation for the given appointment and
  does not read member history
- Older maintenance receipts have no saved random reference and their night id is predictable

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/audit/outcomes
nice -n 10 npx vitest run libs/projections/audit/outcomes/test
```
