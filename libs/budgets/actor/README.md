# Budget decisions

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Budget decisions

**Keeping paid model calls within an agreed allowance**

A paid call or budget change needs a decision → **The actor checks confirmed spending and records the result** → The caller continues or handles a refusal

Several calls can compete for the same remaining allowance. Deciding them in order means a task
that has used its budget cannot start another paid call.

## Where it fits

The budget app uses the actor in its command and usage polling code. It receives an accepted
result or a refusal, which determines whether the requested budget change stands.

### Business logic

```mermaid
flowchart TD
  decision{"Is there budget left at every scope?"} -->|Yes| accepted["The call can be admitted"]
  decision -->|No| other["The call is refused"]
```

- Reaching the allowance exactly blocks the next paid call on that root task.
- Each call counts once at every budget scope, including fractional charges.

[Budget actor source](src/README.md) · [Budget actor tests](test/README.md) · [Technical guide](README.robot.md)
