# Model and spending contracts

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Model and spending contracts

**Managing models and spending**

Connect a model → **Check access and spending details** → Review a charge or limit

An administrator reviewing a charge needs enough detail to understand it. Members also need
clear answers about model choices and stopped requests. These shared checks set out what
Server accepts and returns for each of those tasks.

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

Server checks filters and results with them, and the Web stores check the evidence when a
reviewer opens a call.

The [Server routes](../../../apps/server/src/models/README.md) check query
filters and the resulting rows. They still check the caller's current access
on every request. The [Web stores](../../../apps/web/state/models/spending/README.md)
check evidence when a reviewer opens a call.

### Business logic

- Model reports contain only the details needed to explain a charge.
- These checks do not set the charge, which only the active Budget writer determines.
- Server still checks the caller's current access on every request.
- A paid test uses a fixed question and response limit.
- Spending can be followed from the original reservation, through recorded changes, to the
  current charge.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models` from the
repository root. The contract tests need no running services.
