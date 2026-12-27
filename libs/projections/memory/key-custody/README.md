# Memory revision keys

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Memory projections](../README.md) › Memory revision keys

**Protecting and permanently forgetting saved memories**

A fact or correction is proposed → **This package checks its size and manages its revision key** → The encrypted value is added to the event log

Saved events can be replayed long after someone asks for a fact to be forgotten. Retiring that
revision's key keeps the text unreadable each time the history is replayed.

## Where it fits

The server's memory routes and personal memory tools use the key library, as do the operations
worker and replay program. The forget and cleanup libraries use the erasure history to find
every dependent copy that must also be forgotten.

### Business logic

```mermaid
flowchart TD
  decision{"Has the revision key been retired?"} -->|Yes| accepted["The revision stays hidden"]
  decision -->|No| other["The key store checks for a usable key"]
```

- Every saved revision has its own key.
- A forgotten revision stays hidden permanently, even after a restart.

[Key and erasure source](src/README.md) · [Key safety tests](test/README.md) · [Technical guide](README.robot.md)
