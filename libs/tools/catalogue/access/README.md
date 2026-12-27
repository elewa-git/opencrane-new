# Tool access and member choices

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool catalogue](../README.md) › Tool access and member choices

**Giving people access to a registered tool**

Tool is registered and reviewed → **Access changes and choices are checked and saved** → Later checks decide whether an agent may use the tool

An administrator needs to know that a grant applies to the intended tool and recipient. If
either has changed, a new grant could give access on outdated information.

## Where it fits

The admin permissions area uses this package to change and read tool access, and Server uses it
for integration facts and members' personal choices. The results let administrators review
saved access and members keep a choice that is still permitted.

### Business logic

```mermaid
flowchart TD
  decision{"Is the member's choice still permitted?"} -->|Yes| accepted["Save the choice"]
  decision -->|No| other["Leave the choice unsaved"]
```

- Check both the tool and the recipient before changing access.
- Keep a saved grant on record when a member leaves the organisation.
- Treat the saved access list separately from permission for a particular assistant.

[Access source](src/README.md) · [Technical guide](README.robot.md)
