# Projection table rebuilds

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Projection table rebuilds

**Rebuilding saved views from the event log**

Operator starts a replay → **Copy history into separate tables** → Replace the live tables together

Administrators rely on lists of members, tools and computers being right. If a list needs to be
rebuilt, OpenCrane can recreate it from the event log, which holds the original history. People
can keep reading the current list while the new one is prepared.

## Where it fits

An operator uses the replay command to rebuild the member, tool or computer tables. They can
also check a rebuilt member list against the live one before deciding what to do next.

### Business logic

```mermaid
flowchart TD
  decision{"Did the rebuild succeed?"} -->|Yes| accepted["Replace the live tables"]
  decision -->|No| other["Keep the current tables"]
```

- Readers wait only during the final replacement, not during the whole rebuild.
- If a member rebuild fails, the live member table stays as it was and the unfinished copy is
  removed.

[Rebuild orchestration](src/README.md) · [Rebuild safety tests](test/README.md) · [Technical guide](README.robot.md)
