# Model usage and settlement tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Model usage and settlement tests

**Turning reported model usage into a dependable spending record**

An allowed call holds budget while its usage is awaited → **These tests vary report timing, order and agreement** → A developer reviews how each hold was settled, released or left uncertain

Usage may arrive late, twice or with conflicting amounts. Counting it wrongly distorts a
group's remaining budget and can block its next call or let spending go unnoticed.

## Where it fits

Vitest runs the suite for a developer changing usage collection, expiry or reconciliation. The
results compare saved budget events with expected totals and help locate accounting errors.

### Business logic

```mermaid
flowchart TD
  decision{"Was the expired hold admitted?"} -->|Yes| accepted["Keep it uncertain"]
  decision -->|No| other["Release the hold"]
```

- Repeated or conflicting reports count once, using the larger reported amount
- Late usage belongs to the day of the original call

[Usage, expiry and reconciliation checks](test/README.md) · [Technical guide](README.robot.md)
