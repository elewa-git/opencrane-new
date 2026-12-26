# Private provider reports

Let a test Gateway send the result of an approved model call to Budget.

## What it is responsible for

Allow token counts, an explicit error or uncertainty. The listener refuses
a supplied price or amount. It confirms the permit only after the writer
has handled the report.

## Main files

[The listener](listener.ts) checks its private connection, accepts one
report and checks that the writer still holds its database lease.

[The poll](poll.ts) checks the same session and event log before the Gateway
reader runs. It waits for successful delivery before the writer checks the
month and any overdue reservations. It also checks whether the listener has
accepted a report that is still arriving. Only the test starts a poll.

## How it connects

[The Gateway client](../../../agent-gateway/src/commands/usage.ts) has its
own certificate. [Effects](../../../../libs/events/effects/README.md)
checks the report. [The writer](../../../../libs/models/main/src/budgets/actor.ts)
checks the permit and uses the price table saved on its reservation.
The installed launcher keeps the existing local connection.

## How to run or test it

Run `nice -n 10 npx vitest run apps/budget/test/usage` with the
[local test services](../../test/usage/README.md).
