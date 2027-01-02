# Memory restore checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Memory integration tests](../README.md) › Memory restore checks

**Recovering Memory from an older backup without bringing back facts that people have since asked to forget**

An older backup of Memory events is ready to be replayed → **The suite replays the older events twice against the current deletion markers** → The team uses the result to judge whether recovery still respects deletions

An older backup can still hold facts that were forgotten after it was taken. Without this
check, a recovery could make deleted information searchable again.

## Where it fits

Developers changing Memory recovery run this suite, and the result tells them whether forgotten
facts stay forgotten while other scopes remain readable.

### Business logic

```mermaid
flowchart TD
  decision{"Are the key and the current source history both valid?"} -->|Yes| accepted["Replay the older events and honour the current deletion markers"]
  decision -->|No| other["Refuse the recovery"]
```

- A fact forgotten today stays forgotten, even when an older backup still contains it.

[Memory restore tests](test/README.md) · [Technical guide](README.robot.md)
