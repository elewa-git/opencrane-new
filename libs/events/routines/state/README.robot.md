# Rebuilt routine state

[Rebuilt routine state](README.md)

## Replay contract

`@opencrane/events-routines-state` exports `foldRoutine` and `RoutineState`.
`foldRoutine` is pure and always returns `executionAvailable: false`. Legacy state has no modern
request or run. `RoutineState.appliedEventIds` retains every accepted modern event id in first
delivery order. Duplicate ids return the existing state after schema and stream checks, even
after later controls or retirement. Legacy records add no facts or applied ids. A failed fold
leaves its input and its applied ids unchanged. Migration requires a complete paused update.
An unfinished run stays recorded across controls; completion checks its ids and keeps the first
result. Definition and due comparisons parse stored values again, so JSONB field ordering
cannot change a binding. Custody and live membership/grant/profile checks belong to later PRs.

## Verification

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/events/routines/state/test
```
