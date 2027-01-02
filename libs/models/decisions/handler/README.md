# Model and tool permission checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Model and tool permission checks

**Deciding whether an agent's request may proceed**

An agent's model or tool request reaches Approver → **The handler checks identity, the active turn, access and spending** → An approved request receives a grant for the next stage

Each request must belong to work that is still open and within its spending rules. Without
these checks, a finished turn could keep using models or tools.

## Where it fits

Approver creates the handler with `decisionHandler` and connects it to its listener. The
resulting decision determines whether the requested call can continue.

### Business logic

```mermaid
flowchart TD
  decision{"Do all checks pass?"} -->|Yes| accepted["Grant the call"]
  decision -->|No| other["Refuse the request"]
```

- The computer must be current and its turn open before private context is read
- Gateway can fetch the public verification keys and ask for a final provider check here
- A Memory request needs a named payer even though it incurs no model charge

[Decision handler](src/README.md) · [Technical guide](README.robot.md)
