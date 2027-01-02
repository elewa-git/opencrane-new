# Turn Admission

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Conversation Admission](../README.md) › Turn Admission

**Deciding whether a Computer may start an assistant turn**

A saved request is ready for a Computer → **Access, restrictions and budget are checked** → The start or refusal is recorded

Access can change while a spending check is under way. Checking it before and after means a
member who loses access in that time does not get a new turn.

## Where it fits

The server's conversation bridge and the Computer lifecycle library use this package when
handling turns. They receive the checked turn details or a refusal, which determines whether
the Computer can begin.

### Business logic

```mermaid
flowchart TD
  decision{"Has this turn already been refused?"} -->|Yes| accepted["The saved refusal is recognised"]
  decision -->|No| other["Current admission checks apply"]
```

- The assistant cannot start while someone has requested control.
- Personal work stays in restricted mode only while its private key directory is ready.
- The assistant must match the saved request before its author is treated as the requester.
- A scheduled first start uses the authority supplied by its routine.

[Admission flow](src/README.md) · [Technical guide](README.robot.md)
