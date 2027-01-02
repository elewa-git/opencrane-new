# Model decision history tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Model decision history tests

**Admitting model work using current history and a bounded amount of reading**

Chat, computer, provider and budget events build up → **These tests request decisions against long, changed or inconsistent histories** → A developer examines the decision, reserved money and reading cost

Long conversations still need timely decisions based on current facts. Stale history could
reserve money for work that should have been refused.

## Where it fits

Work on admission, summaries or budget reads calls for this suite. A developer uses its
assertions and measurements to locate stale evidence or growing read costs.

### Business logic

- History restored below its saved summary cannot support a new reservation.
- A timeout after a saved Allow must leave any earlier hold in place.

[Decision history integration tests](test/README.md) · [Technical guide](README.robot.md)
