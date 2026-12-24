# Spending reports

## Direct imports

Import the checked query and response types from
`@opencrane/protocol-models-spending/types` in Models and the cursor library.
Use `/queries` for the filters and `/responses` for the rows. Pass the
checked query to the [page reader](../../../models/main/README.robot.md#spending-page-continuations).
Server validates the full response before sending it.

| Report | Query | Response | Additional filters |
| --- | --- | --- | --- |
| Calls | `spendingCallsQuerySchema` | `spendingCallsResponseSchema` | Paying group, assistant and reservation month |
| Changes | `spendingEffectsQuerySchema` | `spendingEffectsResponseSchema` | Permit |
| Current charges | `currentEffectsQuerySchema` | `currentEffectsResponseSchema` | None |

Convert `limit` to an integer from 1 to 50. An omitted limit defaults to 20.
The optional `continuation` must contain 1 to 4,000 characters. The
[cursor reader](../../../models/spending/cursors/README.robot.md) checks whether
that value belongs to the same report and silo. The original UTC reservation
month uses `YYYY-MM` with a month from 01 to 12.

## Public rows

Each page accepts at most 50 rows. Require non-negative safe integers for
the sequence, projection generation and amounts in euro cents. Keep a null
final amount distinct from zero. Refuse unknown fields on pages, rows and
queries. A report carries no page totals or private work details.

Use `@opencrane/protocol/spending-values` for the charge states and outcomes.
Call positions start at zero. Changes and current charges require a positive
row position. Only call pages accept an empty string in `next`. All reports
accept null at the end. A current charge includes a separate budget position
and effect position.

## Verification

Run `nice -n 10 npx vitest run libs/protocol/models/spending/test` at the root.
The Server checks for [calls](../../../../apps/server/test/spending.test.ts),
[changes](../../../../apps/server/test/spending-effects.test.ts) and
[current charges](../../../../apps/server/test/current-effects.test.ts)
exercise the routes with disposable PostgreSQL, OpenFGA and NATS fixtures.
