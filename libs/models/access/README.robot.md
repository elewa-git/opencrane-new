# Model access

[Model access](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-access/errors` | [src/access-change-errors.ts](src/access-change-errors.ts) |
| `@opencrane/models-access/projection` | [src/access-projection.ts](src/access-projection.ts) |
| `@opencrane/models-access/grants` | [src/grants.ts](src/grants.ts) |

## Contract

- Each command makes one conditional append. Progress is the earliest position reached by all
  three access tables, compared with the event position captured for the request.
- Run `migrateModelGrants` once during upgrade with writers stopped. It is safe to resume after
  a failure.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/access
```
