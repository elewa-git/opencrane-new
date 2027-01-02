# Spending record checks

[Spending record checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-budgets/compare` | [src/compare.ts](src/compare.ts) |
| `@opencrane/projections-budgets/tables` | [src/tables.ts](src/tables.ts) |

## Contract

- `sameBudgetRows` and `sameRows` support comparison by saved values. Column and object key
  order are ignored, while array order and exact balances are preserved.
- Rows are read in bounded batches after the last silo and record identifier, with equal
  numbers taken from the live and replayed sides.
- `versions` records table versions so an upgrade can check whether replay is needed.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/budgets
```
