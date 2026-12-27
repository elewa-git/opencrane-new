# Grant history for access decisions

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Authz](../README.md) › Grant history for access decisions

**Working out which models and tools a member or team may use**

Grant and tool policy changes are recorded in the log → **Relevant grants and tool policy are rebuilt from those records** → The caller uses them to decide on access

Teams rely on grants and revocations being applied in the order they were accepted. A lost
revocation could leave a model available to people who should no longer have it.

## Where it fits

The Models library reads grants while deciding on a model call, and the tools review library
uses the catalogue checks for its choices. Each receives the recorded position to use in its
own decision.

### Business logic

```mermaid
flowchart TD
  decision{"Did access stay valid throughout?"} -->|Yes| accepted["Catalogue renewal is confirmed"]
  decision -->|No| other["Catalogue renewal is refused"]
```

- Only grants and revocations for the model named by the stream are applied
- Catalogue renewal is refused if access changed or the original deadline passed

[Grant and catalogue source](src/README.md) · [Saved grant tests](test/README.md) · [Technical guide](README.robot.md)
