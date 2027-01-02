# Model provider projection

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Model read projections](../README.md) › Model provider projection

**Keeping track of each AI provider's current setup**

Provider change is recorded → **Current details are updated** → Administrator sees the provider's state

When an administrator replaces a provider key, an old test result must not be mistaken for news
about the new key. This record keeps the latest facts together so that later changes start from
the right place.

## Where it fits

Provider administration pages ask for the current setup. The Models library uses the same facts
when choosing a provider, turning one on or retiring one.

### Business logic

```mermaid
flowchart TD
  decision{"Does the late result belong to the current key and attempt?"} -->|Yes| accepted["Record the result"]
  decision -->|No| other["Keep the current facts"]
```

- A late result still counts if it belongs to the current attempt.
- Once the key is replaced or a newer attempt begins, older results cannot replace the current
  facts.

[Provider projection source](src/README.md) · [Technical guide](README.robot.md)
