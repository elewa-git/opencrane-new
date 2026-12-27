# Budget stop turn requests

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Budget stop turn requests

**Halting affected turns after a budget stops**

Budget stop event arrives → **Replay budget at stop time** → Record stop requests

When a budget stops, running assistant work funded by it must halt promptly while unrelated
sessions carry on. Skipping the point-in-time budget rebuild or the list freshness check could
leave stopped work running or halt a turn paid by another budget.

## Where it fits

Both the ops worker and the server chat budget stop module consume this library when handling
budget stop events. They register the returned handler to record stop requests for affected
open turns and use the payer helper to identify which budget funds a queued message.

### Business logic

```mermaid
flowchart TD
  decision{"Conversation list caught up to stop?"} -->|Yes| accepted["Check open turns and request stops"]
  decision -->|No| other["Wait for a retry"]
```

- Queued messages use the personal default active at queue time or the paying group assigned to
  a shared session, while started turns keep their recorded payer.
- Each affected open turn receives at most one stop request, evaluated against the budget state
  rebuilt up to the stop event itself.

[Stop propagation](src/README.md) · [Technical guide](README.robot.md)
