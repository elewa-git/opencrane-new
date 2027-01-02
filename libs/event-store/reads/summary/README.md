# History summaries

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Event Store](../../README.md) › [Event history reads](../README.md) › History summaries

**Working out the current facts from a recorded history**

A caller needs current facts from a history → **The library adds new events to a summary** → The caller uses the summary in its own task

Long histories take time to replay. Reusing earlier progress saves that work, while checks on
each event keep another silo's facts out of a person's results.

## Where it fits

Chat reports request a summary of recorded activity. The facts gathered from the event log come
back and feed into the report.

### Business logic

```mermaid
flowchart TD
  decision{"Is a summary already cached?"} -->|Yes| accepted["Add only the new events"]
  decision -->|No| other["Rebuild from the first event"]
```

- An event from another silo must never enter a summary
- A failed event check returns no partial facts

[History summary source](src/README.md) · [History summary tests](test/README.md) · [Technical guide](README.robot.md)
