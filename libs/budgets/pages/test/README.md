# Personal spending tests

Check that each member sees only their own monthly costs.

## What it is responsible for

Distinguish an absent limit from zero. Cover the default payer, assistant
limits, month changes and charges that cannot be added safely.

## Main files

[The examples](member-budget.test.ts) build budget states with several
members and models and check the resulting charges in euro cents.

## How it connects

[The summary](../src/member-budget.ts) uses [replay totals](../../replay/src/totals.ts).
[Server](../../../../apps/server/test/conversations/realtime/member-budget-live.test.ts)
also checks live updates and revocation.

## How to run or test it

Run `nice -n 10 npx vitest run libs/budgets/pages/test` from the repository
root. The examples need no running services.
