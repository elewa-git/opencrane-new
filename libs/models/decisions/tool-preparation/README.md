# Prepare personal tool access

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Prepare personal tool access

**Checking a tool call made for a member**

An assistant's tool call needs a member's personal access → **Gather the saved facts and recheck the member and assistant** → Live checks run before the call is sent

Access can change after a conversation starts. Without a fresh check, a member who has lost
access could still have a tool used in their name.

## Where it fits

The main model decision code uses this package when a tool call needs personal access. It gets
back prepared access details to carry into the live checks at the send boundary.

### Business logic

```mermaid
flowchart TD
  decision{"Does the server need a personal key?"} -->|Yes| accepted["Prepare the member's personal access"]
  decision -->|No| other["Keep the original access deadline"]
```

- Recheck the member and assistant before permitting a personal tool call.

[Access preparation](src/README.md) · [Technical guide](README.robot.md)
