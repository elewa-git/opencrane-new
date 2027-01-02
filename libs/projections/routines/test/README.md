# Routine table checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Routine tables](../README.md) › Routine table checks


A failure here could lose a saved run during a rebuild or tell a review that no routines exist.

## Main files

- [routines.test.ts](routines.test.ts) — Check rebuilt definitions and runs, interrupted rebuilds
  and events from the wrong stream or silo
- [provider-routine-presence.test.ts](provider-routine-presence.test.ts) — Check the answer when
  the table is current, behind or rebuilt

[How to run the checks](../README.md#how-to-run-or-test-it)
