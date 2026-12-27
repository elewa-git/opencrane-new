# History summary tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Event Store](../../../README.md) › [Event history reads](../../README.md) › [History summaries](../README.md) › History summary tests

These tests address the risk of summaries that miss events, count them twice or mix facts
between silos.

## Main files

- [event-history.test.ts](event-history.test.ts) — Check conversation closure events, silo
  checks and deadlines
- [stream-summary.test.ts](stream-summary.test.ts) — Check incremental reads, retries,
  isolation and cache limits
- [summary-prefix.test.ts](summary-prefix.test.ts) — Check inspection of completed reads
  without further reading

[Verification](../README.robot.md#verification)
