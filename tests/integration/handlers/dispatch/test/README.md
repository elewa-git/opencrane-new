# Dispatch order and safe upgrades

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Handler integration tests](../../README.md) › [Handler dispatch tests](../README.md) › Dispatch order and safe upgrades

Mistakes in locking, ordering or backfill could skip events, repeat effects or let an upgrade
overlap with live dispatch.

## Main files

- [conversation-jobs.test.ts](conversation-jobs.test.ts) — Check conversation job keys and
  saved order across servers
- [dispatcher-pool.test.ts](dispatcher-pool.test.ts) — Check locking and job delivery while
  worker connections are busy
- [dispatcher-readiness.test.ts](dispatcher-readiness.test.ts) — Check readiness after a failed
  dispatch
- [upgrade.test.ts](upgrade.test.ts) — Check upgrade previews, refusals, backfill and private
  diagnostics

[Verification](../README.robot.md#verification)
