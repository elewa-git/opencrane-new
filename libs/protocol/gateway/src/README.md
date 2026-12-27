# Refusal fields

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Agent Gateway refusals](../README.md) › Refusal fields

**Using a model or tool safely**

A service denies the request → **Fill in the shared refusal fields** → Caller recognises the denial

Several services can turn down a request on its way through Agent Gateway. The caller should
be able to read each refusal in the same way. These definitions provide the shared headers
and the safe messages for a denial.

## What it is responsible for

Keep the reply values identical across the services handling a denial.

## Main files

[refusal.ts](refusal.ts) defines the request ID, marker, reason and failure messages.

## How it connects

Models and the Budget receiver write these values into their replies, so a caller can
recognise the refusal and link it to a request.

[Models](../../../models/decisions/handler/src/decision.ts) and the
[Budget receiver](../../../budgets/writer/src/settlement.ts) write those replies.

### Business logic

- Services that report a denial through these definitions share the same marker, reason and
  request ID fields.
- Failure messages are safe to show and contain no private request data.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
