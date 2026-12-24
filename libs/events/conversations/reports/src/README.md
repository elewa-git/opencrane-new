# Report names

The agent and the chat reader need to recognise the same saved changes.

## What it is responsible for

Define the thirteen report names. The caller validates the fields and
checks who may send or read a report.

## Main files

[computer-report-type.ts](computer-report-type.ts) lists the values accepted
from the Computer.

## How it connects

The list has no imports. The [package guide](../README.md) shows which
writers, readers and validators use it.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/report-events.test.ts` from the root.
