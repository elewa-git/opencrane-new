# Current turn and access checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Current turn and access checks

**Confirming that a turn may still continue**

A caller presents a verified turn → **Compare it with saved conversation activity and access** → The caller continues or stops the turn

Access can change while an assistant is working. Without this check, a reply could still be
released after its requester had lost access to the conversation.

## Where it fits

Server code for turn credentials, approvals and private output uses these checks, as do the
reply history and memory libraries. They use the result to decide whether the turn can carry
on.

### Business logic

```mermaid
flowchart TD
  decision{"Has a later event changed the facts checked for this turn?"} -->|Yes| accepted["Stop the decision"]
  decision -->|No| other["Continue with the current decision"]
```

- A pause stops a personal turn as well as a managed one.
- A pass issued before a recall added references must be refused once those references appear.

[Turn activity](src/README.md) · [Technical guide](README.robot.md)
