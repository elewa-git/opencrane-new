# Private provider reports

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Budget](../../README.md) › [Budget startup](../README.md) › Private provider reports

**Recording AI usage**

Gateway reports a call → **Budget records the usage** → Check month and overdue reservations

A usage report from Gateway can arrive just as a month ends or a reservation is due to
expire. Budget waits for saved reports to be delivered before it checks either one. This
helps stop reported usage from being missed.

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

[The Gateway client](../../../agent-gateway/src/usage/client.ts) has its
own certificate. [Effects](../../../../libs/events/effects/README.md)
checks the report. [The writer](../../../../libs/models/main/src/budgets/actor.ts)
checks the permit and uses the price table saved on its reservation.
The installed launcher keeps the existing local connection.

### Business logic

- Reports may contain token counts, an explicit error or uncertainty, and the test listener
  refuses any supplied price or amount.
- The test listener confirms a permit only after the writer has handled its report.
- Losing the lease stops the installed writer.

<details>
<summary>Technical details</summary>

Record Gateway reports before changing the month or expiring reservations.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run apps/budget/test/usage` with the
[local test services](../../test/usage/README.md).
