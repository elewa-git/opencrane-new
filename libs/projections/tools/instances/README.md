# Personal tool run status

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Tool projections](../README.md) › Personal tool run status

**Running a personal tool server for a member**

Run requests and worker reports are saved in the silo event log → **This package replays them into the latest state of each run** → Tool instance code reads that state when handling the run

A member's replacement run cannot start while a stop is still pending. An accurate state shows
when the old Pod is confirmed gone.

## Where it fits

The tool instance commands and the Kubernetes workload code use this package. They get the
state of a member's tool run or its stable identity, which they use when handling starts, stops
and observations.

### Business logic

```mermaid
flowchart TD
  decision{"Is a stop pending?"} -->|Yes| accepted["A replacement must wait"]
  decision -->|No| other["The latest saved state applies"]
```

- A replacement run must wait until the pending stop is resolved
- A member keeps the same tool identity while their startup access remains unchanged

[Run state source](src/README.md) · [Technical guide](README.robot.md)
