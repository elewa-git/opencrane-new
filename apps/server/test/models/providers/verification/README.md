# Verifying a model provider

Check what an administrator can learn by testing a saved credential. A free
connection check and a paid model answer are separate decisions.

## What it is responsible for

Verify permission before forwarding credentials or spending money. Keep each
attempt tied to the connection that the administrator selected. If the provider
does not confirm a result, preserve uncertainty about the final charge.

## Main files

- [Registration and reads](../../../providers.test.ts) check the details shown
  after a key save, a skipped model test or a successful connection check.
- [Charges](charges.test.ts) cover price consent, spending limits and a
  competing call that uses the remaining money.
- [Gateway refusals](gateway.test.ts) check whether an attempt reached the
  provider and whether the budget writer released its hold.
- [Provider replies](responses.test.ts) cover redirects, incomplete replies,
  authentication errors and what the Gateway records.
- [Admission](admission.test.ts) checks a change of role or model while a
  request is waiting to start, plus recovery after an expired reservation.

## How it connects

[Server](../../../../src/providers/README.md) receives the signed request.
The [test installation](../../../support/models/providers/README.md) starts
Agent Gateway and a local provider. The tests count forwarded calls and read
the events that the budget writer saved.

## How to run or test it

Use the [Server test services](../../../README.md) and the local Agent Gateway
binary described in the [test instructions](../../../../../../README.robot.md#run-and-test).
Run from the repository root. Each test prepares its own connection and can
also be selected by name.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/providers.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/providers/verification
```
