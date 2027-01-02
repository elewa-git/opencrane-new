# Shared handler test support

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Handler test fixtures](../README.md) › Shared handler test support

Unrealistic crash points or an inconsistent test clock could hide faults in recovery and
scheduling.

## Main files

- [crash-process.ts](crash-process.ts) — Stop a real process at points around the SQL commit
- [helpers.ts](helpers.ts) — Start disposable services and control the queue clock
- [session-diagnostics.ts](session-diagnostics.ts) — Report database sessions without exposing
  client text
- [upgrade-fixture-handlers.ts](upgrade-fixture-handlers.ts) — Supply handler names for upgrade
  tests

[Verification](../README.robot.md#verification)
