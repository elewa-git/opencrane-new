# Writing one decision

Keep the evidence for a request together until the outcome can be saved.

## What it is responsible for

Report the event ID only when the first conditional append succeeds.

## Main files

[decision-audit.ts](decision-audit.ts) holds one request's evidence.
The caller sets the identity after it checks the active turn.

## How it connects

The writer uses the [decision names](../../../events/decisions/README.md)
and the [silo event store](../../../event-store/main/README.md).
It neither opens a connection nor sends a request to a tool.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
