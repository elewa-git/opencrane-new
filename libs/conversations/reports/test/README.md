# Examples of Computer reports

A report must match both the message expected by Server and the saved event.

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
