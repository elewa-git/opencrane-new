# Model pricing

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Model pricing

**Charging for model calls**

Choose an active model → **Calculate the call's charge** → Give Budget the result

## What this is

Model prices can change while a call is still waiting for its final usage report. This
library works out each charge in euro cents from the price list recorded with that call. A
late report is therefore charged at the prices saved when the money was reserved.

## Where it fits

Models uses the result to reserve money, and Budget uses it to work out the charge from the
provider's usage report. Shared assistants use the active list to leave retired models out
of new grants.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is the usage supported and price list correct?"} -->|Yes| yesPath["Calculate the charge"]
  decision -->|No| noPath["Reject the calculation"]
```

- Retired models are excluded from new grants, while their earlier prices remain available
  for unsettled calls.
- All input tokens, including those read from a cache, decide which price tier applies.
- Input, output, cache reads and cache writes all count towards the charge.
- Fractions of a cent are kept until the caller needs a whole-cent total.
- Unsupported cache usage or a mismatched price list causes the calculation to be rejected.
- This calculation does not approve a request, because the budget writer decides whether the
  budget allows it.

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
