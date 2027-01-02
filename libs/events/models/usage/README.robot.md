# Model usage contract

Import [modelUsageSchema](src/model-usage.ts) from `@opencrane/events-models-usage`.

## Accepted fields

`inputTokens` and `outputTokens` are required. `cachedInputTokens` and
`cacheWriteTokens` are optional. Each count must be a safe integer from zero
to `Number.MAX_SAFE_INTEGER` inclusive. `priceTableId` is a non-empty string.
The schema rejects extra fields. It does not look up a price.

## Saved events

[effect.observed](../../effects/src/effects.ts) and
[budget.settled](../../budgets/main/src/settlements.ts) both accept an optional `usage` object.
Only a positive settlement can carry usage. Earlier records without counts
keep their whole-cent amounts during [replay](../../../budgets/replay/src/state.ts).
When counts are present, Models checks that the saved price table matches
the reservation and the rounded charge matches `settledCents`.

## Verification

Run the [usage checks](README.md#how-to-run-or-test-it). The
[budget tests](../../../budgets/replay/test/budget-replay-fields.test.ts)
also check malformed records during replay.
