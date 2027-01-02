# Retry a model call safely

[Retry a model call safely](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-retries` | [src/call-retry.ts](src/call-retry.ts) |

## Contract

- `grantModelCall` reuses a decision only when the saved permit matches the exact reservation
  and context. The first attempt's expiry stays in force even when fresh access checks are
  slow.
- `refuseCallRetry` passes on known budget and turn refusals and keeps verification failures
  private. After a failed save, the recorded decision is checked again before the result is
  declared uncertain.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/retries
```
