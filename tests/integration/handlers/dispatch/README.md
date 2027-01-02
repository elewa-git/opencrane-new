# Handler dispatch tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Handler integration tests](../README.md) › Handler dispatch tests

**Turning saved events into jobs and upgrading handler subscriptions**

Saved events await dispatch → **These tests exercise job order, readiness and subscription upgrades** → The developer uses the results to assess the dispatch change

An unsafe upgrade could repeat old effects or miss events for a new subscription. Conversation
changes applied out of order could leave a removed member in place.

## Where it fits

A developer or CI runs this suite after a dispatcher or subscription change. Any failure
identifies the ordering, readiness or upgrade rule to investigate.

### Business logic

```mermaid
flowchart TD
  decision{"Does a dispatcher hold the lock?"} -->|Yes| accepted["Refuse the upgrade"]
  decision -->|No| other["Continue the upgrade checks"]
```

- Creation, removal and re-addition for one conversation follow their saved order.
- An upgrade backfills each new subscription once and preserves earlier effects.

[Dispatch order and safe upgrades](test/README.md) · [Technical guide](README.robot.md)
