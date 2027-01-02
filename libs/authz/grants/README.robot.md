# Grant history for access decisions

[Grant history for access decisions](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/authz-grants/catalogue-renewal` | [src/catalogue-renewal.ts](src/catalogue-renewal.ts) |
| `@opencrane/authz-grants/decisions` | [src/decision-grants.ts](src/decision-grants.ts) |
| `@opencrane/authz-grants/grant-recipients` | [src/grant-recipients.logic.ts](src/grant-recipients.logic.ts) |
| `@opencrane/authz-grants/models/decision-grant-row` | [src/models/decision-grant-row.model.ts](src/models/decision-grant-row.model.ts) |

## Contract

- `readDecisionGrants` captures the log position before reading, so callers can check later
  changes again.
- `confirmCatalogueRenewal` examines the full range of changes, so a later renewal cannot hide
  an earlier failure.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/authz/grants
nice -n 10 npx vitest run libs/authz/grants/test
```
