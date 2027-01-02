# Turn token and allowance checks

[Turn token and allowance checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-turn-claims/types` | [src/decision-context.types.ts](src/decision-context.types.ts) |
| `@opencrane/models-decisions-turn-claims/paths` | [src/decision-paths.model.ts](src/decision-paths.model.ts) |
| `@opencrane/models-decisions-turn-claims/token` | [src/decision-turn-token.ts](src/decision-turn-token.ts) |
| `@opencrane/models-decisions-turn-claims/allocation` | [src/turn-allocation.ts](src/turn-allocation.ts) |

## Contract

- `parseTurnToken` validates the signed claims, and `requireManagedTurnClaims` requires a
  complete provider binding.
- `prepareTurnAllocation` reads the active turn and its allocation without exposing the budget
  writer. It keeps an existing refusal distinct from storage and timeout failures.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/turn-claims
nice -n 10 npx vitest run libs/models/decisions/turn-claims/test
```
