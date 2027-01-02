# Audit links

[Audit links](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-audit-links/delegation` | [src/audit-delegation.ts](src/audit-delegation.ts) |
| `@opencrane/projections-audit-links` | [src/audit-links.ts](src/audit-links.ts) |
| `@opencrane/projections-audit-links/publication` | [src/audit-publication.ts](src/audit-publication.ts) |
| `@opencrane/projections-audit-links/routines` | [src/audit-routines.ts](src/audit-routines.ts) |

## Contract

- `delegationPublicId` provides a stable reference that conceals the internal event id
- `commandRef` hashes a command reference and omits it for private maintenance
- Delegation joins use the earliest saved start and withhold the link when its stored fields
  are missing or invalid

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/audit/links
```
