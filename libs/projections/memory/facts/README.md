# Searchable memory facts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Memory projections](../README.md) › Searchable memory facts

**Finding and forgetting saved memories**

Memory events are saved in the event log → **This package builds searchable facts and revision links** → Memory history reads the matching facts

People need to find current facts without seeing ones they asked to forget. Hiding a fact also
hides the copies that depend on it, so forgotten text does not resurface in search.

## Where it fits

The projector and replay programs in the operations app use this projection to build the tables
from saved events. The memory history library reads from it to answer lookups.

### Business logic

```mermaid
flowchart TD
  decision{"Is the fact affected by a forget request?"} -->|Yes| accepted["It stays hidden from search"]
  decision -->|No| other["Its current version can be searched"]
```

- Each fact has one current version, while links from every revision are kept.
- Forgetting a fact hides every affected copy and records the request in the same step.

[Fact projection source](src/README.md) · [Search, erasure and replay tests](test/README.md) · [Memory restore suite](../../../../tests/integration/memory/restore/README.md) · [Technical guide](README.robot.md)
