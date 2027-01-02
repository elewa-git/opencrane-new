# Connection Credential Staging

[Connection Credential Staging](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/secrets-connections-staging/lock` | [src/connection-stage-lock.ts](src/connection-stage-lock.ts) |
| `@opencrane/secrets-connections-staging/material` | [src/connection-stage-material.ts](src/connection-stage-material.ts) |

## Contract

- `withConnectionStage` acquires and holds the database lock across staging, append recovery
  and cleanup.
- `stageMaterial` stages credential values through connection custody and returns only a
  verified storage identity.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/secrets/connections/staging
```
