# Provider Draining and Turn Admission

[Provider Draining and Turn Admission](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-providers-turns/drain` | [src/provider-drain.ts](src/provider-drain.ts) |
| `@opencrane/models-providers-turns` | [src/provider-turns.ts](src/provider-turns.ts) |

## Contract

- `managedProviderCallsEnabled` checks switch-on state from saved history without loading every
  provider connection.
- `providerDrainCommand` checks for an earlier attempt with the same command ID and guards the
  append against concurrent switch-on or access changes.
- `providerTurnAdmission`, `chatRouting`, `queuedPersonalPayer` and `personalBudgetStatus`
  start from an unconfigured baseline and replay provider and budget history in saved order.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/providers/turns
```
