# Gateway usage checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [External call outcomes](../README.md) › Gateway usage checks

**Paying for an assistant's external calls**

Receive a provider's usage report → **Refuse claims it cannot make** → Let Budget calculate the charge

A provider can say how many tokens a call used, but Budget alone decides what that call
costs. These tests send example reports to the validator in memory. They confirm that valid
token counts and failure reports are still accepted.

## What it is responsible for

Accept the existing token and failure reports. Reject amounts, prices,
approval claims and observations for a different operation.

## Main files

[Usage tests](gateway-usage.test.ts) send independent examples to the
[report validator](../src/gateway-usage.ts).

## How it connects

The validator reads the [token counts](../../models/usage/README.md)
used on recorded receipts. These tests run in memory.

### Business logic

- A failure on a valid example means real usage reports could be turned away.
- A failure on a refused example means a report could smuggle in an amount, a price, an
  approval claim or an observation for a different operation.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/effects/test` at the repository root.
