# Recording budget refusals

[Recording budget refusals](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-admission-refusals` | [src/budget-refusal.ts](src/budget-refusal.ts) |

## Contract

- `recordBudgetRefusal` saves the refusal, and `recoverBudgetRefusals` finds saved refusals
  during recovery.
- Recovery uses the first saved computer closure for each turn stopped by its budget.
- Recovery respects cancellation and the deadline supplied by the caller.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/admission/refusals
```
