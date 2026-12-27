# Recorded routine events

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Routine sender fixtures](../README.md) › Recorded routine events

**Running a scheduled routine**

Record the routine's original command → **Add a stop for an exhausted allowance** → Check that the Computer sees the refusal

A routine may run out of money before its next piece of paid work. These examples supply the
recorded history for that moment, including a one-cent request against an exhausted
allowance, so tests need no scheduled wait. A failure could mean that paid work continued
after the budget stop, or that the Computer never saw the refusal.

## What it is responsible for

Record the original command identifier and payload. Supply a stop issued by
the budget writer when a test needs to refuse further paid work.

## Main files

[Routine events](routine-event.ts) supplies the event envelope and an example
of a one-cent request against an exhausted allowance.

## How it connects

Sender and session tests add their own event identifiers, then use this history to interrupt
a routine.

[Sender tests](../../../routines/sender/routine-sender.test.ts) and
[session tests](../../../routines/session/routine-session.test.ts) provide the event identifiers.
The [sender fixtures](../README.md) check the Computer observes the refusal.

## How to run or test it

With the Server test services available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/sender/routine-sender.test.ts
```
