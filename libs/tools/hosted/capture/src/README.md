# Recording a hosted run

[Hosted capture](../README.md) checks whether a list of tools still belongs
to the approved Pod when the worker finishes reading it.

## What it is responsible for

Save the observed start and the checked list in order. Recover only the
result of the original request if the event log loses a reply.

## Main files

[hosted-capture.ts](hosted-capture.ts) checks the original registration,
matches the workload and asks the catalogue agent for the tool definitions.
[The transport contract](hosted-capture.types.ts) restricts the agent to
requesting the service description and pages of tool definitions.

## How it connects

The [image reader](../../../catalogue/src/hosted/hosted-image-reader.ts)
reads decisions from saved events. [Tool review](../../../review/README.md)
rebuilds the policy from those events. The calling worker supplies the
connection and the event store.

## How to run or test it

Use the [capture tests](../README.md#how-to-run-or-test-it).
