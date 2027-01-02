# Write integration suites

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Event store integration suites](../../README.md) › [Event store write tests](../README.md) › Write integration suites

Protects against duplicate event storage, broken idempotency, malformed appends, and lost
replies during broker restarts.

## Main files

- [append-outcomes.test.ts](append-outcomes.test.ts) — Verifies write outcome evidence,
  uncertain duplicate readbacks, receipt scrubbing, and cross-silo duplicate refusals
- [append.test.ts](append.test.ts) — Checks stream setup, malformed write rejection, duplicate
  recognition, category reads and restart retry bounds. Checks that cancellation keeps
  the reason and recovery evidence even when the reason is a revoked proxy.
- [conversation-command.test.ts](conversation-command.test.ts) — Validates conversation and
  preference stream rules, subject matching, empty-stream creation, and legacy close
  compatibility
- [history-checked.test.ts](history-checked.test.ts) — Tests expected-position checks,
  eight-way write races, lost NATS replies, and incremental history lookups
- [oauth-publication.test.ts](oauth-publication.test.ts) — Checks atomic account access
  position validation when NATS receives a publication write

[Verification](../README.robot.md#verification)
