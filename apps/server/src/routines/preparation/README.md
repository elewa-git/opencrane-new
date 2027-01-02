# Prepare a routine turn

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Routines in Server](../README.md) › Prepare a routine turn

**Running a scheduled routine**

Claim the scheduled run → **Prepare a private session** → Deliver the turn

Access or budgets can change between a routine being claimed and its work starting. This
step checks again that the people, assistant, Computer and spending allowance are still
suitable. It then prepares a private session for one attempt.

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

Delivery takes the prepared turn and supplies the Computer connection. New automatic runs
remain disabled.

[Delivery](../delivery/README.md) supplies the Computer connection. The
[chat bridge](../../chat/routines/README.md) prepares its thread. The
[budget owner](../delivery/routine-delivery-owner.ts) checks leadership
before a sender uses the allowance.

### Business logic

- The original worker, owner and assistant must all remain eligible.
- The Computer and spending allowance are checked again before a turn is admitted.
- If preparation fails, the Computer thread is cancelled.

## How to run or test it

Use the [Server test services](../../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/session
```
