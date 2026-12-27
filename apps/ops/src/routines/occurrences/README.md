# Routine occurrences

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Background workers](../../../README.md) › [Workers and operator commands](../../README.md) › [Routine workers](../README.md) › Routine occurrences

**Running scheduled routines**

The scan finds a candidate → **Its scheduled time is checked** → One outcome is saved

A routine may come due after its schedule or someone's access has changed. The worker reads
the current schedule and checks who can act before saving a result. The time may then be
recorded as claimed, missed or skipped. The normal worker starts with scheduling disabled.

## What it is responsible for

Read the current schedule and check who can act before saving a result.
Keep a repeated request tied to its original occurrence.

## Main files

- [Due time](routine-due.ts) checks a claim against saved access and schedule changes.
- [Missed time](routine-missed.ts) checks when a late run can be recorded.
- [Skipped time](routine-skip.ts) records a skip for an occupied slot.

## How it connects

The scan supplies the candidates, and Events defines the outcomes that can be recorded.

The [scan](../dispatch/routine-scan.ts) selects candidates.
[Events](../../../../../libs/events/README.md) defines the recorded outcomes.

### Business logic

```mermaid
flowchart TD
  decision{"Is the slot already occupied?"} -->|Yes| yesPath["Record a skip"]
  decision -->|No| noPath["Check for a claim or missed time"]
```

- A claim is checked against saved access and schedule changes.
- A late run is recorded as missed only when the checks allow it.
- A skip is recorded when the slot is already occupied.
- A repeated request stays tied to its original occurrence.

## How to run or test it

Follow the [occurrence tests](../../../test/routines/occurrences/README.md)
to exercise access changes and clock transitions.
