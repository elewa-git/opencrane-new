# Delegation History Projection

[Delegation History Projection](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-delegations` | [src/delegations.ts](src/delegations.ts) |

## Contract

- The exported `delegations` projection parses delegation and Computer turn events with `zod`
  checks and stores task and turn tables in the projection database.
- Replay discards both tables and rebuilds them from the authoritative event log, recording
  history only and granting no access or work execution.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/delegations
```
