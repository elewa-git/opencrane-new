# History source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Audit history](../../README.md) › [Audit history entries](../README.md) › History source

Start with `audit.ts` to see how events become rows and how those rows are read. Then read
`audit-record.ts` for the details that may be shown.

## Main files

- [models](models/README.md) — Describes a saved history row
- [audit-filters.ts](audit-filters.ts) — Selects event types and builds query filters
- [audit-record.ts](audit-record.ts) — Chooses what administrators may see about an event
- [audit-summary.ts](audit-summary.ts) — Explains the outcome of a row from its evidence
- [audit.ts](audit.ts) — Saves history rows and reads them with their evidence
- [audit-rebuild.ts](audit-rebuild.ts) — Rebuilds saved history and its position

[Verification](../README.robot.md#verification)
