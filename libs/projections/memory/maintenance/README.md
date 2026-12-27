# Memory maintenance inputs

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Memory projections](../README.md) › Memory maintenance inputs

**Reviewing saved memories overnight**

Saved facts change or reach their expiry → **This package selects whole facts that fit the review limit** → The nightly memory job uses the selection

A nightly review needs a bounded set of complete facts. Facts left out of one review remain
due, so they are not mistaken for reviewed ones.

## Where it fits

The nightly memory job calls the selector and receives the facts to include in its review. The
server, worker and projector startup use the separate database helpers to work with the Memory
tables.

### Business logic

```mermaid
flowchart TD
  decision{"Does the next whole fact fit?"} -->|Yes| accepted["Add it to the review"]
  decision -->|No| other["Stop and leave it due"]
```

- Only whole facts are selected, and a large first fact cannot be skipped.
- A reviewed fact that expires becomes due once more.

[Maintenance source](src/README.md) · [Review selection tests](test/README.md) · [Technical guide](README.robot.md)
