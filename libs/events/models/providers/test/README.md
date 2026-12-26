# Provider record examples

Keep the saved provider settings readable as the request contracts change.

## What it is responsible for

Check model names, key references, prices in cents and the choices recorded during retirement.

## Main files

[Provider examples](providers.test.ts) pin the saved choices independently of the production values.

## How it connects

[Provider checks](../src/providers.ts) run in memory.
[Protocol](../../../../protocol/models/chat-default/src/setup.ts) reads the same binding choices.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/models/providers/test` at the root.
