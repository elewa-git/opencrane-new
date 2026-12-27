# Safe refusal replies

[Safe refusal replies](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-refusals` | [src/decision-refusal.ts](src/decision-refusal.ts) |

## Contract

- `decisionRefusalBody` returns the request id or a safe reason. `privateDecisionReason` gives
  operators a fixed reason without logging the request or credentials.
- Private logs keep the original failure and cause, including a `ZodError` that does not
  inherit from `Error`.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/refusals
nice -n 10 npx vitest run libs/models/decisions/refusals/test
```
