# Recording a hosted run

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tools](../../README.md) › [Hosted tool capture](../README.md) › Recording a hosted run

**Publishing a hosted tool**

Observe the approved run → **Read and recheck its tools** → Send the list for review

A running tool could be replaced while its list is being read. Once reading finishes, the
worker checks whether the list still belongs to the approved run. The observed start and the
checked list are saved in order.

## What it is responsible for

Save the observed start and the checked list in order. Recover only the
result of the original request if the event log loses a reply.

## Main files

[hosted-capture.ts](hosted-capture.ts) checks the original registration,
matches the workload and asks the catalogue agent for the tool definitions.
[The transport contract](hosted-capture.types.ts) restricts the agent to
requesting the service description and pages of tool definitions.

## How it connects

The calling worker supplies the connection and event store, and tool review rebuilds its
policy from the saved events.

The [image reader](../../admission/src/hosted-image-reader.ts)
reads decisions from saved events. [Tool review](../../../review/README.md)
rebuilds the policy from those events. The calling worker supplies the
connection and the event store.

### Business logic

- The catalogue agent may request only the service description and pages of tool
  definitions.
- If the event log loses a reply, only the result of the original request can be recovered.

<details>
<summary>Technical details</summary>

[Hosted capture](../README.md) checks whether a list of tools still belongs
to the approved Pod when the worker finishes reading it.

</details>

## How to run or test it

Use the [capture tests](../README.md#how-to-run-or-test-it).
