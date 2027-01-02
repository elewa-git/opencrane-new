# Provider record examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Model events](../../README.md) › [Model provider records](../README.md) › Provider record examples

**Managing silo model providers**

Update provider request contracts → **Run pinned provider examples** → Confirm older settings stay readable

Saved provider settings must stay readable when the rules for new requests change. These
tests compare the saved choices with separately written examples covering model names, key
references, prices in cents and retirement decisions. A failure warns that a change may stop
older settings being read or alter choices that Protocol also uses.

## What it is responsible for

Check model names, key references, prices in cents and the choices recorded during retirement.

## Main files

[Provider examples](providers.test.ts) pin the saved choices independently of the production values.

## How it connects

[Provider checks](../src/providers.ts) run in memory.
[Protocol](../../../../protocol/models/chat-default/src/setup.ts) reads the same binding choices.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/models/providers/test` at the root.
