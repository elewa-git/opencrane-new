# Model and spending contracts

Find the fields Server accepts and returns for model connections and spending reviews.

## What it is responsible for

Keep each model report limited to the details needed to explain a charge.
The [Models domain](../../models/README.md) decides what was spent.

## Main files

[Model access](access/README.md) checks grants, recipient searches and saved changes.
[Chat setup](chat-default/README.md) checks saved choices and the switch to managed calls.
[Verification](verification/README.md) fixes the question and response limit for a paid test.
[Provider checks](provider-checks/README.md) match gateway receipts to reviewed connections.
[Provider replies](providers/README.md) check connection details and refusal reasons.
[Model usage](usage/README.md) checks which assistants use a model.
[Personal ChatGPT plan](chatgpt/README.md) checks account linking, the validated redirect and when usage expires.

[Budget contracts](budgets/README.md) check limits, stopped turns and the private
monthly summary in chat. [Spending](spending/README.md) describes the three reports, from the original
reservation through recorded changes to the current charge. Web uses its
[stop and charge choices](spending/src/spending.types.ts) when a member reviews a limit
or an administrator records the final cost of a call.

[Call reviews](effects/README.md) check evidence and saved decisions when
an administrator opens a call from the Spending page.

## How it connects

The [Server routes](../../../apps/server/src/models/README.md) check query
filters and the resulting rows. They still check the caller's current access
on every request. The [Web stores](../../../apps/web/state/models/spending/README.md)
check evidence when a reviewer opens a call.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models` from the
repository root. The contract tests need no running services.
