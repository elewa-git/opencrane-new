# Spending reports

## Direct imports

Import the checked query and response types from
`@opencrane/protocol-models-spending/types` in Models and the cursor library.
Import `CallEvidence` from `/values` for the charge shown on a call and in
[change history](../../record/history/README.robot.md). Its ordered values are
`held`, `settled`, `unknown` and `not_dispatched`. A charge with unknown evidence
still requires review even when an amount is recorded.

Use `/queries` for the filters and `/responses` for the rows. Both the direct
readers and HTTP routes use `defaultReportRows` and `maximumReportRows`
from `/queries`. Pass the
checked query to the [page reader](../../../models/spending/pages/README.robot.md#spending-page-continuations).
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

Call positions start at zero. Changes and current charges require a positive
row position. Only call pages accept an empty string in `next`. All reports
accept null at the end. A current charge includes a separate budget position
and effect position.

## Budget and charge choices

Use `@opencrane/protocol-models-spending/values` for the names used in Web forms
and [budget checks](../../main/README.robot.md#account-links-and-spending).
The report checks use `EffectEventType` from `@opencrane/events-effects`.
The module takes its browser choices from Zod enums over the
[saved values](../../../events/effects/src/effect-values.ts). It does not
load the report validators or the event registry.

The separate [budget scope](../../../events/fields/README.robot.md#budget-scope)
selects the organisation, a group or an assistant. A stop names
the limit, what the member can do about it and how far the call progressed.
`ObservationOutcome` describes one attempt. A failed attempt can still cost money.
`EffectState` describes the charge. A missing outcome and a decision waiting for
the budget to apply it are both unresolved.

## Verification

Run `nice -n 10 npx vitest run libs/protocol/models/spending/test` at the root.
The Server checks for [calls](../../../../apps/server/test/budgets/spending/spending.test.ts),
[changes](../../../../apps/server/test/budgets/spending/spending-effects.test.ts) and
[current charges](../../../../apps/server/test/budgets/spending/current-effects.test.ts)
exercise the routes with disposable PostgreSQL, OpenFGA and NATS fixtures.
