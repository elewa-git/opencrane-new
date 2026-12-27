# Budget contracts

## Limits and choices

Import `BudgetSummary`, `BudgetStopStatus` and `MemberBudget` from
`@opencrane/protocol-models-budgets/types` for type-only use.
Import the validators from `@opencrane/protocol-models-budgets`.
Server and Agent Gateway use `budgetCommandPath` for private `POST /budgets` commands.
`budgetCommandSchema` requires `commandId`, `expectedSequence` and a non-negative
safe integer `ceilingCents`. A global change may set `dailyCeilingCents` and
`defaultPayingGroupId`. Group and assistant changes require a `scopeId`.
Use `budgetScopeSchema` to check the scope selected by the editor.
The editor takes its choices from `budgetScopeSchema.enum`. Its keys are
`Organisation`, `PayingGroup` and `Assistant`. Each maps to the
[recorded payer name](../../../events/fields/README.robot.md#budget-scope).

`budgetSummarySchema` reads the saved sequence, limits and reported charges.
`budgetResponseSchema` reads the `budget` field of a model settings reply.
It ignores unrelated settings. A 422 response must match
`spendingChoiceRefusalSchema` exactly to let the editor offer a new payer.

`budgetChoicesQuerySchema` accepts only paying groups and assistants.
An omitted limit defaults to 20. Page sizes run from 1 to 50.
`budgetChoicesResponseSchema` returns at most 50 rows, a status and nullable
`next`. Older stored identifiers can include a colon. The command still
requires a valid record identifier. See [Server's access checks](../../../../apps/server/README.robot.md#named-spending-choices).

Import `BudgetCapStatus`, `BudgetChoicesStatus` and `BudgetChoiceRefusal` from
`@opencrane/protocol-models-budgets/choices`. The directory can still be
applying changes even when an individual payer has a saved limit.
The reply can distinguish an unreadable limit from an unconfigured one.

## Stopped turns

`budgetStopStatusSchema` accepts a bare `not_stopped` reply or a `stopped`
reply with reasons, affected work, calls and stream positions. The period and
cause use the same [fields](../../../events/budgets/main/README.robot.md#limits-and-periods)
as the recorded stop. A charged
call can carry `chargedCents`. A held or possibly sent call can carry
`heldCents`. A released call carries neither. The route checks the caller
before deciding which amounts may appear.
See the [notification contract](../../main/README.robot.md#saved-budget-stop-notifications)
for the separate message that prompts a read.

## Private monthly budget

Import `memberBudgetSchema` directly from `@opencrane/protocol-models-budgets/member`.
It accepts only `limitCents`, `usedCents`, `leftCents`, `resetAt` and `models`.
A missing limit or remaining balance is null. Zero is a real amount.
Each row names a model and how much the member spent in whole euro cents.

## Verification

Run `nice -n 10 npx vitest run libs/protocol/models/budgets/test`.
The [context examples](../../connection/socket/test/conversation-frames.test.ts) also verify that
older chat messages without a private budget still parse.
