# Memory maintenance inputs

[Memory maintenance inputs](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-memory-maintenance/database` | [src/memory-database.ts](src/memory-database.ts) |
| `@opencrane/projections-memory-maintenance` | [src/memory-maintenance.ts](src/memory-maintenance.ts) |

## Contract

- `selectMaintenanceInputs` chooses from metadata only and stops before a whole fact that would
  exceed 16 KiB.
- `memoryProjectionDatabaseUrl` looks for Memory tables first and leaves shared chat and group
  tables in the public schema. A malformed address is rejected without attaching the supplied
  credentials to the error.
- `memoryProjectionSchema` keeps these rebuildable tables apart from the public tables checked
  during a pilot restore.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/memory/maintenance
nice -n 10 npx vitest run libs/projections/memory/maintenance/test
```
