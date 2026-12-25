# Model pricing

## What this is

Calculate model charges in euro cents using the tariff recorded with each call.

A tariff is the price list for a model. An assistant can use the current list
for a new request. A late receipt needs the prices saved for the original call.

## Where it fits

[Models](../README.md) uses these prices when it chooses a model and
reserves money. [Budget settlement](../main/src/budgets/settlement/README.md)
checks the charge when the provider reports how many tokens it used.
[Shared assistants](../../agents/shared/README.md) also use the list to
exclude retired models from new grants.

```mermaid
flowchart LR
  assistants["Shared assistants"] -.->|active choices| prices["Model pricing"]
  models["Models"] -.->|reserve money| prices
  settlement["Budget settlement"] -.->|check the charge| prices
```

The calculation runs in the caller's process. It needs no database,
credentials or connection to the provider.

## What it is responsible for

- Identify active models while keeping earlier prices for unsettled calls.
- Select the price tier using all input tokens, including those read from a cache.
- Calculate the charge for input, output, cache reads and cache writes.

## Processes it handles

A caller records the tariff ID when it reserves money. A receipt supplies the
token counts. The calculation rejects unsupported cache usage or a mismatched
tariff. It keeps fractions of a cent until the caller needs a whole-cent total.
The budget writer decides whether to let the request proceed.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/models-pricing
nice -n 10 npx vitest run libs/models/pricing/test
```

For a call with 100,000 input tokens and 100,000 output tokens, this tariff
charges 570 euro cents.

```ts
import { costCents } from '@opencrane/models-pricing';

const chargeCents = costCents('gpt-6-astra', 100_000, 100_000);
```

## Where to read more

Read the [calculation rules](README.robot.md), [price list](src/README.md)
and [worked examples](test/README.md).
