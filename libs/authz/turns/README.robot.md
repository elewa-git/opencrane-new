# Turn identity and origin checks

[Turn identity and origin checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/authz-turns/binding` | [src/turn-binding-check.ts](src/turn-binding-check.ts) |
| `@opencrane/authz-turns/origin` | [src/turn-origin.ts](src/turn-origin.ts) |

## Contract

- `requireRecordedActiveTurn` compares signed turn details with the original server record.
- `checkTurnOrigin` reads only newer events at each recheck, and an incomplete or regressing
  stream never grants access.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/authz/turns
nice -n 10 npx vitest run libs/authz/turns/test
```
