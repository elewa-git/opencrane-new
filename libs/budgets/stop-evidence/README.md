# Evidence for stopping spending

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Evidence for stopping spending

**Ending spending on a task for a recorded reason**

A pause, removal or approval decision is saved → **This package checks that the record applies to the run** → The caller uses the checked reason to handle the stop

A stop is permanent for the root task and covers its children. Checking the saved reason first
prevents an unrelated event from ending someone's work.

## Where it fits

Server code for routine pauses, approval stops and delivery stops uses this package, as does
the budget actor. They get back checked evidence for the affected run and use it when handling
a stop.

### Business logic

```mermaid
flowchart TD
  decision{"Does the saved evidence match the run?"} -->|Yes| accepted["The reason can support a stop"]
  decision -->|No| other["The stop is refused"]
```

- The saved event must apply to the run being stopped.
- An administrator's authority is checked as it stood when they made the pause.

[Stop evidence source](src/README.md) · [Technical guide](README.robot.md)
