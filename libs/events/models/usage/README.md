# Model usage records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Model events](../README.md) › Model usage records

**Accounting for AI model spending**

Model reports its usage → **Check the token counts** → Calculate the charge

## What this is

Every AI model call uses tokens, the small units of text a model reads and writes. Someone
checking the bill later needs reliable counts and the price table that applied. This package
checks those details so the cost can be worked out again from saved events.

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

### Business logic

- Counts for tokens read from or written to a cache are optional, but they are checked when
  present.
- Every record must name its price table, and any extra field causes a rejection.
- Passing the check shows that the fields are valid, but it does not charge a payer.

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
