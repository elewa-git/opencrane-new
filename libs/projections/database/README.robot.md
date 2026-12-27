# Projection database adapters

[Projection database adapters](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-database/postgres` | [src/pg.ts](src/pg.ts) |
| `@opencrane/projections-database/pglite` | [src/pglite.ts](src/pglite.ts) |
| `@opencrane/projections-database/testing` | [test/database.ts](test/database.ts) |

## Contract

- Callers own the PostgreSQL pool, TLS settings and pool error listener for `pgDb`,
  `connectProjectionDb`, `connectMemberFeed`, `connectMcpCatalogue` and `connectComputers`.
- Callers own the engine supplied to `pgliteDb` and close it after the projection runner stops.
- PostgreSQL feeds issue `LISTEN` ahead of initial reads, and acquiring an unheld command lock
  avoids setting the same SQL timeout twice.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/database
nice -n 10 npx vitest run libs/projections/database/test
```
