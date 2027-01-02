# Examples of Computer reports

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Computer reports in a conversation](../README.md) › Examples of Computer reports

**Testing saved Computer reports**

Send samples to report reader → **Check events in catalogue** → Block turn admission reports

A code change could make Server misread a Computer report or save the wrong details. These
tests check that each accepted report produces a valid conversation event with the expected
name, destination and fields. They also check that a Computer cannot submit a turn admission
event as a report.

## What it is responsible for

Show that each accepted report can produce a valid conversation event.
Keep the example names independent so a changed wire value fails the test.

## Main files

[report-events.test.ts](report-events.test.ts) checks the original message
type, the destination stream and the fields selected for storage. It also
tries a turn admission event that a Computer cannot submit as a report.

## How it connects

The test passes each example to the [report reader](../src/README.md) and
looks up the saved event in the [catalogue](../../../events/main/README.md).
No running Computer or database is needed.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/reports/test/`
from the repository root. See the [contract](../README.robot.md).
