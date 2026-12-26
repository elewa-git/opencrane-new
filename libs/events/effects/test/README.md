# Gateway usage checks

Keep the provider's usage evidence separate from Budget's calculation of a charge.

## What it is responsible for

Accept the existing token and failure reports. Reject amounts, prices,
approval claims and observations for a different operation.

## Main files

[Usage tests](gateway-usage.test.ts) send independent examples to the
[report validator](../src/gateway-usage.ts).

## How it connects

The validator reads the [token counts](../../models/usage/README.md)
used on recorded receipts. These tests run in memory.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/effects/test` at the repository root.
