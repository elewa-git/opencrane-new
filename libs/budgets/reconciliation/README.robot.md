# Charge review and resolution

[Charge review and resolution](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/budgets-reconciliation/access` | [src/effect-access.ts](src/effect-access.ts) |
| `@opencrane/budgets-reconciliation/types` | [src/effect-access.types.ts](src/effect-access.types.ts) |
| `@opencrane/budgets-reconciliation` | [src/reconciliation.ts](src/reconciliation.ts) |

## Contract

- `readEffectChange` returns the saved resolution only. That record does not prove settlement
  or external success.
- Reservation and provider reports are read within the same deadline. This package makes no
  provider call and retries no external action.
- A resolution is matched by its command before its operator and outcome are checked, since the
  same amount may recur.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/budgets/reconciliation
nice -n 10 npx vitest run libs/budgets/reconciliation/test
```
