# Routine delivery and consent

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Routine requests](../README.md) › Routine delivery and consent

**Running scheduled work**

Record consent and approval → **Check they still allow delivery** → Deliver or stop the work

A Routine may be ready to deliver work long after someone agreed to it. These tests check
the owner's identity, the company's consent and any approval that has since expired. A
failure could mean that work was delivered for the wrong owner, without company consent or
after its approval ran out.

## What it is responsible for

Verify owner identity and company consent before delivery. Check what a saved approval
expiry stops.

## Main files

- [routine-company-broker.test.ts](routine-company-broker.test.ts)
- [routine-delivery-owner.test.ts](routine-delivery-owner.test.ts)
- [routine-approval-expiry-stop.test.ts](routine-approval-expiry-stop.test.ts)
- [company-opt-in-read.test.ts](company-opt-in-read.test.ts)
- [company-opt-in-write.test.ts](company-opt-in-write.test.ts)

## How it connects

Each test combines a recorded run and its Computer with an example owner, account selection
and tool approval to check whether delivery may continue.

[Routine fixtures](../../support/routines/README.md) provide a recorded run and the Computer
that can receive it. [Company examples](../../support/routines/company/README.md) provide
the owner, account selection and approval for a tool call.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/delivery
```
