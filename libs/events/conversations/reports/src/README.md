# Report names

The agent and the chat reader need to recognise the same saved changes.

## What it is responsible for

Define the thirteen report names and describe the two that record a lost reply
or a private process exiting. The caller checks who can send or read a report.

## Main files

[computer-report-type.ts](computer-report-type.ts) lists the values accepted
from the Computer. [Native refusals](native.ts) tell readers which kind of request
the process made and how the Computer answered it. [private-reports.ts](private-reports.ts) pairs the loss
and exit reports with their checks and examples.

[Failure reasons](bridge-failure-reason.ts) give the Computer and Server the same
safe descriptions of a failed turn. [Command labels](command-activity-label.ts)
describe commands without exposing their arguments.

## How it connects

The list of names has no imports. The private reports use
[turn checks](../../turns/README.md) and the [event builder](../../../definitions/README.md). The [package guide](../README.md) shows which
writers, readers and validators use it.

## How to run or test it

Run `nice -n 10 npx vitest run libs/conversations/reports/test/report-events.test.ts` from the root.
