# Routine occurrences

Decide whether a scheduled time can be claimed, missed or skipped.

## What it is responsible for

Read the current schedule and check who can act before saving a result.
Keep a repeated request tied to its original occurrence.

## Main files

- [Due time](routine-due.ts) checks a claim against saved access and schedule changes.
- [Missed time](routine-missed.ts) checks when a late run can be recorded.
- [Skipped time](routine-skip.ts) records a skip for an occupied slot.

## How it connects

The [scan](../dispatch/routine-scan.ts) selects candidates.
[Events](../../../../../libs/events/README.md) defines the recorded outcomes.

## How to run or test it

Follow the [occurrence tests](../../../test/routines/occurrences/README.md)
to exercise access changes and clock transitions.
