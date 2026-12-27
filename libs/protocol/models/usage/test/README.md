# Model usage examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Model usage](../README.md) › Model usage examples

**Choosing models for assistants**

Save a model choice → **Test the agreed names** → Show the model table

A saved model choice names its target, which is an assistant or the silo, and says whether
it is active or paused. These examples write those names out by hand, separately from the
checking code. A failure means the website could misread a saved choice, for instance by
failing to recognise a paused one.

## What it is responsible for

Keep the expected wire names independent of the validator.

## Main files

[Model usage tests](model-usage.test.ts) check the assistant and silo targets
and the active and paused states.

## How it connects

Contributors run these examples after changing the usage checks, and related message tests
cover extra fields on assistant rows and saved choices.

The tests exercise the [public checks](../src/README.md).
[Message field tests](../../../connection/checks/test/message-fields.test.ts) also check
extra fields on assistant rows and bindings.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/usage/test` at the root.
