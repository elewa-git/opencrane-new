# Delegation History Projection

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Delegation History Projection

**Keeping a history of delegated tasks and the work done on their Computers**

Read task and Computer records → **Check each relevant record** → Update the task history

One task can hand work to another, which makes it hard to see where a result came from. This
history links each child task to the task that started it and to the turns on its Computer. It
is copied from the event log and can be rebuilt from it.

## Where it fits

The background service that keeps OpenCrane's histories up to date uses this library to fill in
the task and Computer records. Those records are then used to retrace a delegated task.

### Business logic

```mermaid
flowchart TD
  decision{"Does the completion use the same record format as the start?"} -->|Yes| accepted["Keep the first outcome"]
  decision -->|No| other["Reject the completion"]
```

- The first recorded outcome is kept, even if another arrives later.
- This history only records what happened, so it gives no access and starts no work.

[Delegation projection source](src/README.md) · [Technical guide](README.robot.md)
