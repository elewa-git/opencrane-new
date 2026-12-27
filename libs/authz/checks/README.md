# Access checks at the moment of action

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Authz](../README.md) › Access checks at the moment of action

**Confirming that a member still has access before their work is saved or a turn begins**

A member or routine asks to do something → **Current access is checked against the event log** → The caller proceeds or refuses the action

Access can change while a request is in progress. Checking again before the write stops someone
who has just lost access from still changing a conversation or saved memory.

## Where it fits

Server routes for assistants and chat approvals use this library, as do the routine handlers in
the ops app. They get back the current permissions or a refusal, which decides whether the work
continues.

### Business logic

```mermaid
flowchart TD
  decision{"Is access still current?"} -->|Yes| accepted["The action can continue"]
  decision -->|No| other["The action is refused"]
```

- A write or turn start is refused when the access behind it is out of date
- Each Memory operation has its own access deadline, chosen before any grants are checked

[Access check source](src/README.md) · [Member state tests](test/README.md) · [Technical guide](README.robot.md)
