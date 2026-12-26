# Model usage records

## What this is

Check the token counts and price table identifier saved for a model call.
A token is a small unit of text that a model reads or writes. These counts
let the budget writer check how much a call cost.

## Where it fits

This [Events](../../README.md) package runs in memory wherever OpenCrane
checks a saved call or rebuilds spending. It opens no network connection.
[Effects](../../effects/README.md) checks the reported result.
[Budgets](../../budgets/README.md) checks the final charge. [Models](../../../models/main/src/budgets/README.md)
uses the saved price table to calculate the charge in euro cents.

```mermaid
flowchart LR
  effects["libs/events/effects<br/>reported calls"] -.-> usage["libs/events/models/usage<br/>token count checks"]
  budgets["libs/events/budgets<br/>final charges"] -.-> usage
  models["libs/models/main<br/>spending and replay"] -.-> usage
  usage -.-> zod["Zod<br/>field checks"]
```

## What it is responsible for

- Require whole numbers for the tokens the model read and wrote.
- Check optional counts for tokens read from or written to a cache.
- Require a price table identifier and reject extra fields.

## Processes it handles

A model reports usage. The budget writer can read those counts again when
it rebuilds spending from saved events. A negative or fractional token count
fails the check. Repeating the check alone never charges a payer.

## How to run or test it

Run from the repository root. The [event tests](../../../../tests/events/registry/test/security-rules.test.ts)
cover valid and malformed token counts.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-models-usage
nice -n 10 npx vitest run tests/events/registry/test/security-rules.test.ts
```

```ts
import { modelUsageSchema } from '@opencrane/events-models-usage';

const usage = modelUsageSchema.parse({
  inputTokens: 9,
  outputTokens: 19,
  priceTableId: 'openai-2026-10-02-eur95',
});
```

## Where to read more

- [Usage fields](README.robot.md) lists the accepted values and optional counts.
- [Model events](../README.md) explains how these records fit together.
- [Models and spending](../../../../docs/architecture/areas.md#models-and-spending) describes who sets the price.
- [Budget replay](../../../budgets/replay/src/state.ts) checks the saved charge against the counts.
