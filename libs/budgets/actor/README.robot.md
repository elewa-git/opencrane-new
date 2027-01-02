# Budget decisions

[Budget decisions](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/budgets-actor` | [src/actor.ts](src/actor.ts) |

## Contract

- `BudgetActor` binds one writer to a silo, event store and clock. It replays the budget stream
  before accepting changes and recovers pending writes before each operation takes its turn.
- Queued operations keep their original waiting deadline, and a refusal still releases the
  queue. A shorter access check does not extend an earlier limit.
- Concurrent calls are admitted until their actual costs exhaust the allowance, so callers
  should not treat it as a cap on calls already admitted.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/budgets/actor
nice -n 10 npx vitest run libs/budgets/actor/test
```
