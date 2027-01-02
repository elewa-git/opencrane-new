# Audit history entries

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Audit history](../README.md) › Audit history entries

**Finding and examining past activity**

Events are saved in the log → **Permitted fields become searchable history entries** → A viewer opens an entry and its evidence

Someone investigating an action can follow the related records in one place. Private command
previews stay out of the entries they read.

## Where it fits

The server's audit routes use this library to return history entries and their details. The
operations app also uses it to select the projection and to rebuild it during replay.

### Business logic

```mermaid
flowchart TD
  decision{"Do the actor and reservation match the effect?"} -->|Yes| accepted["The resolution is accepted"]
  decision -->|No| other["The resolution is rejected"]
```

- Only event types with safe fields belonging in the history are included
- A person is identified only when the recorded principal matches the verified field
- Changes to allowed destinations stay separate from relay reports

[History source](src/README.md) · [History tests](test/README.md) · [Technical guide](README.robot.md)
