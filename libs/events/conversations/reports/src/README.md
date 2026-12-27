# Report names

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Conversation events](../../README.md) › [Computer reports](../README.md) › Report names

**Defining Computer report names**

List accepted report names → **Attach safe labels and types** → Match saved conversation activity

Agents and chat readers need to recognise the same saved changes. These files list the
thirteen report names accepted from a Computer. They also provide labels for refused
requests, failed turns and commands without exposing command arguments. The caller checks
who can send or read each report.

## What it is responsible for

Define the thirteen report names and the labels they can carry.
The caller checks who can send or read a report.

## Main files

[computer-report-type.ts](computer-report-type.ts) lists the values accepted
from the Computer. [Native refusals](native.ts) tell readers which kind of request
the process made and how the Computer answered it.

[Failure reasons](bridge-failure-reason.ts) give the Computer and Server the same
safe descriptions of a failed turn. [Command labels](command-activity-label.ts)
describe commands without exposing their arguments.
[Journal types](report.types.ts) derive the two saved field types from these values.

## How it connects

[Conversation activity](../../activity/README.md) uses these names to describe
lost replies and a private process exiting. The [package guide](../README.md)
shows which writers and readers can use the names without loading validators.

## How to run or test it

Run `nice -n 10 npx vitest run libs/conversations/reports/test/report-events.test.ts` from the root.
