# Routine delivery and consent

Check which recorded choices still permit a routine to deliver work.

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

[Routine fixtures](../../support/routines/README.md) provide a recorded run and the Computer
that can receive it. [Company examples](../../support/routines/company/README.md) provide
the owner, account selection and approval for a tool call.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/delivery
```
