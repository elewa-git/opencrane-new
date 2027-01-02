# Spending limit updates

[Spending limit updates](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/budgets-limits` | [src/budget-config.ts](src/budget-config.ts) |

## Contract

- `configureBudget` bounds membership history reads separately from the final access check,
  pins membership and resource revisions once, and rechecks them before each write.
- Invoked from the Models admission command path, this library runs in-process without starting
  any service or owning the calling process.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/budgets/limits
```
