# Model refusal checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Model refusal checks

**Explaining why a model request cannot proceed**

A request reaches an access or budget check → **These tests examine refusals and dependency failures** → The caller gets a public reply while fixed reasons stay in private logs

Someone whose access was removed needs a firm refusal, while an outage needs a different
response. Confusing them could send support after the wrong problem or expose private failure
details.

## Where it fits

A developer runs this suite with Vitest after changing access decisions, error replies or
diagnostic logging. The results show whether a fault lies in the decision, its public wording
or its private record.

### Business logic

```mermaid
flowchart TD
  decision{"Is access already known to be refused?"} -->|Yes| accepted["Keep the refusal"]
  decision -->|No| other["Report unavailable if a required check fails"]
```

- A known access refusal still applies when another service is unavailable.
- Public replies must not reveal the private cause of a failed read.

[Refusal scenarios](test/README.md) · [Technical guide](README.robot.md)
