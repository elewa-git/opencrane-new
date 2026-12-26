# Provider check examples

Check which commands the settings API can sign before a provider request.

## What it is responsible for

Keep field order stable and refuse incomplete or mixed free and paid requests.

## Main files

[Request examples](request.test.ts) use the public command validator and independent wire values.

## How it connects

[Web](../../../../../apps/web/state/models/providers/README.md) sends a reviewed command.
The [agent tests](../../../../agents/verification/test/README.md) cover the later network request.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/verification/test` at the root.
