# Outbound access rules

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Outbound access rules

**Managing approved outbound destinations**

Changes to outbound access are saved as events → **This package rebuilds the current rule from those events** → Readers look up the saved rule

Operators need a revoked destination to remain revoked after a rebuild. The original receipt
references also let them trace the rule to its recorded history.

## Where it fits

The projector startup uses this package when setting up its projections. The resulting policy
view is rebuilt from events and supplies the saved rule to readers.

### Business logic

```mermaid
flowchart TD
  decision{"Is the saved rule valid?"} -->|Yes| accepted["It can be used in the rebuilt view"]
  decision -->|No| other["It is refused"]
```

- Malformed, numeric and internal destinations are refused
- A saved rule must have a valid subject and a matching actor

[Outbound rule source](src/README.md) · [Outbound rule checks](test/README.md) · [Technical guide](README.robot.md)
