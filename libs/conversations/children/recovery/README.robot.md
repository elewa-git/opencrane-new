# Side conversation hold and recovery

[Side conversation hold and recovery](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-children-recovery/hold` | [src/child-hold.ts](src/child-hold.ts) |
| `@opencrane/conversations-children-recovery` | [src/recover-child-requests.ts](src/recover-child-requests.ts) |

## Contract

- `childRequestStage`, `waitsForChildStart` and `childRequestHeld` enforce the same rule before
  delivery and on first-turn reporting, and older conversations without a parent intent follow
  ordinary admission.
- `ChildRecoveryRow` accepts PostgreSQL BIGINT stream positions arriving as text alongside
  numeric saved event positions, applying one checked position to single requests and paged
  rows.
- `recoverChildRequest` rebuilds the original audience from saved request joins and skips
  stages already completed.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/children/recovery
```
