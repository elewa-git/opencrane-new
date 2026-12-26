# Prepare a routine turn

Trace the checks between a recorded claim and an attempt to deliver work.

## What it is responsible for

Require the original worker, owner and assistant to remain eligible. Check
the selected Computer and spending allowance again before admitting a turn.
A saved receipt alone never permits a later send.

## Main files

- [Session](routine-session.ts) checks the claim and creates the private session.
- [Input](routine-input.ts) saves the instructions once for that occurrence.
- [Computer](routine-computer.ts) arranges a thread and cancels it on failure.
- [Allowance](routine-root.ts) asks the budget owner to reserve money for the turn.
- [Activation](routine-activation.ts) admits a single attempt after fresh checks.

## How it connects

[Delivery](../delivery/README.md) supplies the Computer connection. The
[chat bridge](../../chat/routines/README.md) prepares its thread. The
[budget owner](../delivery/routine-delivery-owner.ts) checks leadership
before a sender uses the allowance.

## How to run or test it

Use the [Server test services](../../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routine-session.test.ts
```
