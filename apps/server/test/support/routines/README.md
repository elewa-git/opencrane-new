# Routine sender fixtures

Follow one scheduled run from admission to the private thread on a Computer.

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

The [sender tests](../../routines/sender/routine-sender.test.ts) pass these values to the
[Server sender](../../../src/routines/delivery/routine-sender.ts) and the Computer bridge.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run apps/server/test/routines/sender/routine-sender.test.ts --maxWorkers=1`.
