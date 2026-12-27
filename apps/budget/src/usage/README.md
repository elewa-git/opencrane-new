# Private provider reports

Record Gateway reports before changing the month or expiring reservations.

## What it is responsible for

Allow token counts, an explicit error or uncertainty. The test listener refuses
a supplied price or amount. It confirms the permit only after the writer
has handled the report.

## Main files

[The listener](listener.ts) checks its private connection, accepts one
report and checks that the writer still holds its database lease.

[The poll](poll.ts) checks the writer session first. The launcher then
checks its own services and uses the reader once. Budget checks the event
log and waits for delivery before checking the month and overdue reservations.
The installed process has a single local reader. Tests with a private listener
also check whether another report is still arriving. A lost lease stops
the installed writer.

## How it connects

[The Gateway client](../../../agent-gateway/src/commands/usage.ts) has its
own certificate. [Effects](../../../../libs/events/effects/README.md)
checks the report. [The writer](../../../../libs/models/main/src/budgets/actor.ts)
checks the permit and uses the price table saved on its reservation.
The installed launcher keeps the existing local connection.

## How to run or test it

Run `nice -n 10 npx vitest run apps/budget/test/usage` with the
[local test services](../../test/usage/README.md).
