# Verifying a model provider

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Model configuration](../../README.md) › [Provider settings](../README.md) › Verifying a model provider

**Connecting a model provider**

Administrator saves a key → **Test the connection** → Decide on a paid answer

After saving a provider key, an administrator needs to know whether it works. A free
connection check and a paid model answer are separate decisions, so these tests cover each
one. A failure could mean that money is spent without permission or consent, that a result
is attached to the wrong connection or that an uncertain charge is presented as final.

## What it is responsible for

Verify permission before forwarding credentials or spending money. Keep each
attempt tied to the connection that the administrator selected. If the provider
does not confirm a result, preserve uncertainty about the final charge.

## Main files

- [Registration and reads](providers.test.ts) check the details shown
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

Server receives each signed request, and the tests count the calls reaching a local provider
and compare them with the events saved by the budget writer.

[Server](../../../../src/providers/README.md) receives the signed request.
The [test installation](../../../support/models/providers/README.md) starts
Agent Gateway and a local provider. The tests count forwarded calls and read
the events that the budget writer saved.

## How to run or test it

Use the [Server test services](../../../README.md) and the local Agent Gateway
binary installed by the [tool setup script](../../../../../../spikes/s0-1c-real-model-smoke/scripts/fetch-tools.sh).
Run from the repository root. Each test prepares its own connection and can
also be selected by name.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/providers/verification
```
