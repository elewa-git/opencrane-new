# Paid test fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Paid model test request](../README.md) › Paid test fields

**Testing a model before use**

Administrator approves a test → **Build the fixed request** → Admission compares the request

A paid model test should send exactly what the administrator approved. These files hold the
fixed request, the agent's name and the gateway timeout. Only the model name can vary, so
the sender and the checker work from the same wording.

## What it is responsible for

Construct the fixed body and name the agent and the gateway timeout.

## Main files

[Commands](command.types.ts) name the checks Web offers and the consent fields for a paid test.
[Request checks](request.ts) validate the action and its fields before admission.
[Replies](reply.ts) check returned model names, answer content and token counts.
[Verification](verification.ts) accepts the model name as its only variable input.

## How it connects

The verification agent sends the request built here. Provider admission compares every field
and its order before the call can go any further.

The [agent](../../../../agents/verification/README.md) sends the body.
[Provider admission](../../../../models/main/src/admission/providers/README.md)
rejects a request with different fields or field order.

### Business logic

- A paid test must carry the required consent fields.
- A request with different fields or a different field order is refused.
- Returned model names, answer content and token counts are checked as well.

## How to run or test it

Run the [agent tests](../README.md#how-to-run-or-test-it) without a live connection.
