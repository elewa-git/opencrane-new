# Private sessions for Routines

Check that the worker prepares a private conversation for one scheduled run.
A saved instruction stays private even when the worker has to recover a lost reply.

## What it is responsible for

Check who may start the turn, which allowance pays for it and what a later
stop or change of access prevents. Keep the scheduler disabled.

## Main files

- [Session and input](../../routine-session.test.ts) checks the saved conversation,
  first message, privacy and the owner's right to stop the run.
- [Allowance and activation](routine-root.test.ts) ties the spending limit and approval
  to the chosen Computer and thread.
- [Dispatch cases](dispatch-cases.ts) check whether an activated worker can make model
  and tool requests when access changes.
- [The shared fixture](session-fixture.ts) starts a private event store and permission
  service, then supplies the same access checks at each preparation step.
- [Examples](examples.ts) give the tests independent examples of saved values.

## How it connects

The [preparation code](../../../src/routines/preparation/README.md) checks saved
requests and the worker's current authority. The Ops fixtures control the claim
and clock during tests. A local tool records whether a request reached it.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routine-session.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/session
```
