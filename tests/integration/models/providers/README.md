# Provider availability and retirement

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Provider availability and retirement

**Keeping model calls tied to an available provider while administrators change connections**

A model call is matched to a provider connection → **These tests examine availability changes, retirement and exact signed commands** → Developers assess how the change affects new and active calls

A provider can be withdrawn while requests are still moving. Missing that change could send new
work through a retired connection or lose the charge for a response already under way.

## Where it fits

Developers run this suite through the test runner when changing provider selection, retirement
or command checks. Scenario results help locate the stage where a decision diverged.

### Business logic

```mermaid
flowchart TD
  decision{"Was the reply already streaming?"} -->|Yes| accepted["Finish it and keep the charge"]
  decision -->|No| other["Refuse dispatch and release any unsent hold"]
```

- A model must remain continuously available from selection through dispatch.
- A late result cannot reactivate a retired provider.

[Provider change tests](test/README.md) · [Technical guide](README.robot.md)
