# Model provider test helpers

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website and browser tests](../../README.md) › [Website test helpers](../README.md) › Model provider test helpers

**Checking model settings**

Open a provider screen → **Submit a setup or paid test** → Check commands and request count

Testing a model provider can cost money, so an administrator needs clear control over when
that happens. These helpers use the visible controls and count priced requests, including
those cancelled before a reply arrives. A failure can mean that the wrong setting was
submitted or an unexpected paid request was made.

## What it is responsible for

Find the controls a person uses, check the submitted command and count the
priced requests even when the person cancels before the reply arrives.

## Main files

- [Model controls](model-controls.ts) find actions by their visible labels.
- [Provider commands](provider-command.types.ts) cover setup, model selection and
  chat defaults.
- [Paid checks](provider-paid-check.ts) hold a response until the test releases it.

## How it connects

The provider screen tests use the real setup stores with these helpers and release simulated
replies when the scenario needs them.

The [provider screens](../../../src/app/features/models/providers/README.md)
use the real setup stores. Tests check the saved commands against Protocol and
control when the [delayed reply](../deferred-reply.ts) arrives.

## How to run or test it

Run the matching Angular tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/models/providers/**/*.spec.ts'
```
