# Safe replay of older role changes

[Safe replay of older role changes](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/authz-backfill` | [src/backfill.ts](src/backfill.ts) |

## Contract

- `requireEarlierRoleChanges` waits for earlier role changes on the other stream before
  permissions are changed.
- `ownerAtTransfer` checks authority at the saved transfer, before later step-downs or
  removals.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/authz/backfill
nice -n 10 npx vitest run libs/authz/backfill/test
```
