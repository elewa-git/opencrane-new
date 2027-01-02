# Run allowances and refusals

[Run allowances and refusals](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/budgets-root/refusal` | [src/budget-refusal.ts](src/budget-refusal.ts) |
| `@opencrane/budgets-root` | [src/root-budget.ts](src/root-budget.ts) |
| `@opencrane/budgets-root/allowance` | [src/root-allowance.procedure.ts](src/root-allowance.procedure.ts) |
| `@opencrane/budgets-root/models/call-retry` | [src/models/call-retry.model.ts](src/models/call-retry.model.ts) |

## Contract

- Exact charges are added before the displayed total is rounded. The allowance check uses the
  unrounded usage.
- `turnRootId` gives repeated attempts for the same installation, conversation and turn one
  stable run identifier.
- Callers must save the run before reading its allowance or recording a stop.
  `RootBudgetRefused` carries the reason and remaining allowance.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/budgets/root
```
