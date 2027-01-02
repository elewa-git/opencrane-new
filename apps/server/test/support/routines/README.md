# Routine sender fixtures

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › Routine sender fixtures

**Running a scheduled routine**

Admit the scheduled run → **Send its instructions to a private thread** → Check what started, stopped or was charged

A routine is designed to let an assistant carry out saved instructions at a scheduled time,
but it is not generally available. These examples follow one test run into its private
thread on a Computer. A failure could mean that work used the wrong thread, continued after
access was removed or stopped another active thread.

## What it is responsible for

Keep the saved instructions and the native turn distinct. The tests can
request another thread to check which turn may still use the original one.

## Main files

- [Company approvals](company/README.md) vary the proof of the owner’s approved tool call.
- [Saved history](history/README.md) supplies the events that interrupt a running routine.
- [Routine delivery](delivery/README.md) records starts and spending limits.
- [Sender identity](sender-identity.ts) supplies the run, chat, message and turn
  identifiers. Each test updates the selected thread after preparation.
- [Sender fixture](sender-fixture.ts) starts the test services and a Computer bridge.
  It records starts and interrupts so each scenario can check what actually ran.
- [Admission](sender-admission.ts) prepares the worker and can revoke access before a send.
- [Company result](sender-company-result.ts) saves the decision, result and settlement.
- [Stop and recovery](sender-prohibition.ts) checks the interrupted run while a second
  thread stays active.

## How it connects

Sender tests pass these prepared values to the Server and Computer bridge, then compare the
recorded starts, interrupts and spending limits.

The [sender tests](../../routines/sender/routine-sender.test.ts) pass these values to the
[Server sender](../../../src/routines/delivery/routine-sender.ts) and the Computer bridge.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run apps/server/test/routines/sender/routine-sender.test.ts --maxWorkers=1`.
