# Model provider test helpers

Check what an administrator can change on a provider and when a test may incur a charge.

## What it is responsible for

Find the controls a person uses, check the submitted command and count the
priced requests even when the person cancels before the reply arrives.

## Main files

- [Model controls](model-controls.ts) find actions by their visible labels.
- [Provider commands](provider-command.types.ts) cover setup, model selection and
  chat defaults.
- [Paid checks](provider-paid-check.ts) hold a response until the test releases it.

## How it connects

The [provider screens](../../../src/app/features/models/providers/README.md)
use the real setup stores. Tests check the saved commands against Protocol and
control when the [delayed reply](../deferred-reply.ts) arrives.

## How to run or test it

Run the matching Angular tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/models/providers/**/*.spec.ts'
```
