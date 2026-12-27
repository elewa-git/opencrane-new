# Routine table updates

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Routine tables](../README.md) › Routine table updates


The table definition comes first. The other two files read it or rebuild it.

## Main files

- [routines.ts](routines.ts) — Create and update the tables, and list routines in their original order
- [routine-rebuild.ts](routine-rebuild.ts) — Replace the tables from saved events in one transaction
- [provider-routine-presence.ts](provider-routine-presence.ts) — Report whether a silo has any
  routines after checking that the table is current

[Technical guide](../README.robot.md)
