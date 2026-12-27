# Run allowances and refusals

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Run allowances and refusals

**Keeping a single run within its agreed spending limit**

A turn is ready to start paid work → **The run's allowance and wider limits are checked** → Work proceeds or the caller learns why it stopped

One long task can consume money meant for other work. A separate allowance for each run stops
its next paid call once earlier usage has consumed the limit.

## Where it fits

Model admission, child computer starts, memory maintenance and routine activation use these
checks before work begins. They receive the budget position or a refusal that explains the
spending stop.

### Business logic

```mermaid
flowchart TD
  decision{"Has the run used its allowance?"} -->|Yes| accepted["Refuse the next paid call"]
  decision -->|No| other["Check the wider spending limits"]
```

- A run keeps the allowance set on its first turn, and a retry must describe the same run and
  limit.
- A refused turn stays refused even if the limit is raised later.

[Allowance and refusal source](src/README.md) · [Technical guide](README.robot.md)
