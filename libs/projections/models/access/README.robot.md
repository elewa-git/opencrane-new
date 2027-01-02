# Model access projection

[Model access projection](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-models-access/rebuild` | [src/model-access-rebuild.ts](src/model-access-rebuild.ts) |
| `@opencrane/projections-models-access` | [src/model-access.ts](src/model-access.ts) |

## Contract

- Live updates in `modelAccess` and replays in `replayModelAccess` share the same grant update
  logic, and `rebuildModelAccessProjection` rebuilds grant and assistant name tables beside
  live tables.
- `readToolGrantReferences` reads only the requested silo on a shared subject and returns at
  most 101 ordered references, and `ModelGrantState` preserves recorded times whether the
  database returns text or a date.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/models/access
nice -n 10 npx vitest run libs/projections/models/access/test
```
