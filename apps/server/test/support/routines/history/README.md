# Recorded routine events

Build the history needed to test a routine without waiting for a scheduled run.

## What it is responsible for

Record the original command identifier and payload. Supply a stop issued by
the budget writer when a test needs to refuse further paid work.

## Main files

[Routine events](routine-event.ts) supplies the event envelope and an example
of a one-cent request against an exhausted allowance.

## How it connects

[Sender tests](../../../routines/sender/routine-sender.test.ts) and
[session tests](../../../routines/session/routine-session.test.ts) provide the event identifiers.
The [sender fixtures](../README.md) check the Computer observes the refusal.

## How to run or test it

With the Server test services available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/sender/routine-sender.test.ts
```
