# Gateway refusal fields

## Decision response

Import `DecisionRefusal` from `@opencrane/protocol-gateway/refusal`.
The request reference uses `x-request-id`. A denied request may have the
recorded reason `request_refused`. Do not copy that field from a client.
Use `x-opencrane-decision: refused` only on a trusted refusal response.
Remove the same header from an installed tool's reply before sending it on.

## Caller checks

The marker alone cannot identify the cause. A Computer checks the expected
status and reply for the operation. A refusal cannot authorise another send.
When the [audit](../../models/decision-audit/README.robot.md) cannot confirm
an append, return the separate audit failure reply without a permit.
This module imports no writer, transport or application code.
