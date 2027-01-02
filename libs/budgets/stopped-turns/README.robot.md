# Budget stop turn requests

[Budget stop turn requests](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/budgets-stopped-turns` | [src/budget-stop-handler.ts](src/budget-stop-handler.ts) |

## Contract

- `budgetStopHandler` reconciles messages queued by the stop time with started or closed turns
  while preserving queue order, drops completed turns, and rechecks whether the conversation
  closed or the turn ended after a competing write.
- The conversation feed projection only locates open sessions and can be rebuilt from the
  authoritative event log, while `queuedPayer` and `budgetStopHandler` run inside host callers
  without starting any service.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/budgets/stopped-turns
```
