# Turn identity and origin checks

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Authz](../README.md) › Turn identity and origin checks

**Confirming that a model call belongs to a genuine, active turn**

A turn starts and its details are recorded → **Signed details and origin are matched to the record** → The model decision continues or is refused

A turn may be stopped or moved to another computer after its pass is issued. These checks keep
a stopped routine from continuing to spend or send on a member's behalf.

## Where it fits

The Models library uses these checks when deciding on a call, allocating a turn or handling a
retry. A match lets its decision continue, while a mismatch leads to refusal.

### Business logic

```mermaid
flowchart TD
  decision{"Does the turn match its record?"} -->|Yes| accepted["The decision continues"]
  decision -->|No| other["The call is refused"]
```

- A delegation chain must begin with the recorded requester
- A shared turn cannot use tools attached to a personal session

[Turn check source](src/README.md) · [Turn binding tests](test/README.md) · [Technical guide](README.robot.md)
