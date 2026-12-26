# Price calculation

Import from `@opencrane/models-pricing`. See the [package guide](README.md)
for the relationship between model selection, reservation and settlement.

## Tariffs

[Pricing](src/pricing.ts) names the active table with `priceTableId`.
Use `models` to find the saved table for a specific model. `isActiveModel`
excludes retired entries. A saved receipt may still refer to one of them.
A supplied tariff ID must match the table on that entry.

## Token counts and rounding

Count all prompt tokens in `inputTokens`. Cached reads and cache writes are
disjoint parts of the input. Together they cannot exceed it. Each count
must be a non-negative safe integer. Reject a non-zero cache count when its
price is absent. Use the short tier up to and including `shortContextTokens`.

Keep `costUnits` in integer units until a total needs rounding.
`unitsPerCent` is the number of those units in one euro cent. `roundedCents`
rounds up and refuses a total outside the safe integer range. `costCents`
performs both steps for a single receipt.

## Verification

[The tariff tests](test/pricing.test.ts) use amounts calculated independently
from the price table, including the first token above the short tier.
