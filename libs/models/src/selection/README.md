# Model selection

Keep the model choice for a task with the connection that provides it.

## What it is responsible for

Track the default choice and any choices made for individual assistants.
Preserve a saved pause when the installation repeats its setup.

## Main files

- [Providers](providers/README.md) checks connection settings, model choices and retirement.

## How it connects

[Call admission](../admission/providers/README.md) checks the selected connection
again before using it for a turn.

## How to run or test it

Follow the [provider checks](providers/README.md#how-to-run-or-test-it) to start the test services.
Run `nice -n 10 npx vitest run libs/models/test/provider-retirement.test.ts` from the repository root.
