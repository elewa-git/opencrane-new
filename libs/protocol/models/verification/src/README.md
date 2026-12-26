# Paid test fields

Keep the verification agent and provider admission in agreement about the permitted request.

## What it is responsible for

Construct the fixed body and name the agent and the gateway timeout.

## Main files

[Commands](command.types.ts) name the checks Web offers and the consent fields for a paid test.
[Request checks](request.ts) validate the action and its fields before admission.
[Replies](reply.ts) check returned model names, answer content and token counts.
[Verification](verification.ts) accepts the model name as its only variable input.

## How it connects

The [agent](../../../../agents/verification/README.md) sends the body.
[Provider admission](../../../../models/main/src/admission/providers/README.md)
rejects a request with different fields or field order.

## How to run or test it

Run the [agent tests](../README.md#how-to-run-or-test-it) without a live connection.
