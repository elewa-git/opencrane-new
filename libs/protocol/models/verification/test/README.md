# Provider check examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Paid model test request](../README.md) › Provider check examples

**Testing a model before use**

Review the test choice → **Try valid and broken commands** → Sign the accepted command

Before a provider is contacted, the settings service must recognise exactly which check the
administrator chose. These examples try complete, incomplete and mixed commands, including
one that blends a free check with a paid test. A failure could mean that an unclear request
gets signed, or that the field order has changed and admission would refuse a genuine test.

## What it is responsible for

Keep field order stable and refuse incomplete or mixed free and paid requests.

## Main files

[Request examples](request.test.ts) use the public command validator and independent wire values.

## How it connects

Contributors run these examples after changing the command checks, while the agent's own
tests cover the later network request.

[Web](../../../../../apps/web/state/models/providers/README.md) sends a reviewed command.
The [agent tests](../../../../agents/verification/test/README.md) cover the later network request.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/verification/test` at the root.
