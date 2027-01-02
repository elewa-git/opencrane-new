# Database adapters

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Projection database adapters](../README.md) › Database adapters

Start with the PostgreSQL adapter because the running services use it. The PGlite adapter
offers the same database access for an engine the caller already owns.

## Main files

- [pg.ts](pg.ts) — PostgreSQL queries, locks and change alerts
- [memory-lock-log.infra.ts](memory-lock-log.infra.ts) — Records how long a Memory command waits for its lock
- [pglite.ts](pglite.ts) — PGlite queries for a caller-owned engine

[Verification](../README.robot.md#verification)
