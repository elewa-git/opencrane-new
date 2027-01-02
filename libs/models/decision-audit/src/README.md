# Writing one decision

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Decision audit](../README.md) › Writing one decision

**Recording a permission decision**

Receive the checked identity → **Gather and save the evidence** → Return the event ID

A permission decision is useful to a reviewer only if its evidence stays together. This code
holds the details of one request, such as the checked identity and the outcome, until they
can be saved as a single record.

## What it is responsible for

Report the event ID only when the first conditional append succeeds.

## Main files

[decision-audit.ts](decision-audit.ts) holds one request's evidence.
The caller sets the identity after it checks the active turn.

## How it connects

The access checks set the identity after checking the active turn, then use the returned
event ID as proof that the decision was saved.

The writer uses the [decision names](../../../events/decisions/README.md)
and the [silo event store](../../../event-store/main/README.md).
It neither opens a connection nor sends a request to a tool.

### Business logic

- The event ID is reported only when the first save for that request succeeds.
- Saving a decision never sends the request to a tool, which remains the caller's job.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
