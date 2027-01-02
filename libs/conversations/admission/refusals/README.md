# Recording budget refusals

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Conversation Admission](../README.md) › Recording budget refusals

**Handling a turn stopped by its budget**

A turn is refused because of its budget → **The refusal is saved without reserving money** → The bridge acknowledges the refusal

A restarted computer may have no reports left to replay. The saved refusal lets the server
recover the outcome of a turn stopped by its budget.

## Where it fits

The server's turn admission code uses this library to record a budget refusal. Its bridge
resume code uses the library to recover refusals that were already saved.

### Business logic

- A refusal is saved before the bridge acknowledges it.
- Recording a refusal reserves no money.

[Refusal records](src/README.md) · [Technical guide](README.robot.md)
