# Model usage examples

Pin the target and state names that Web reads from saved model choices.

## What it is responsible for

Keep the expected wire names independent of the validator.

## Main files

[Model usage tests](model-usage.test.ts) check the assistant and silo targets
and the active and paused states.

## How it connects

The tests exercise the [public checks](../src/README.md).
[Message field tests](../../../main/test/message-fields.test.ts) also check
extra fields on assistant rows and bindings.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/usage/test` at the root.
