# Queue behaviour under load and failure

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Handler integration tests](../../README.md) › [Handler queue tests](../README.md) › Queue behaviour under load and failure

Lost checkpoints, exhausted connections or duplicate schedule triggers could leave background
work delayed or repeated.

## Main files

- [gateway-attempt.test.ts](gateway-attempt.test.ts) — Check attempt limits, cancellation and
  lock timeouts
- [nightly.test.ts](nightly.test.ts) — Check that two timekeepers produce one nightly trigger
  in UTC
- [polling-pool.test.ts](polling-pool.test.ts) — Check that slow polls leave connections for
  other queries
- [queue-startup.test.ts](queue-startup.test.ts) — Exercise queue startup with registered
  handlers
- [runtime.test.ts](runtime.test.ts) — Check recovery, retries, stream order and deduplication

[Verification](../README.robot.md#verification)
