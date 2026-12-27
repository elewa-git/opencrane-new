# Retry a model call safely

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Retry a model call safely

**Recovering a model call that is sent again**

A model call is repeated after an earlier attempt → **Find the first attempt and check its saved allowance** → The caller continues the same call or receives a refusal

A dropped connection should not cost a team twice. Without this check, one repeated call could
take a second amount from the same budget.

## Where it fits

The main model decision code and the native delegation check use this package when granting or
repeating a call. They get back the recorded grant or a refusal, which decides whether the call
can continue.

### Business logic

```mermaid
flowchart TD
  decision{"Is the original allowance still valid?"} -->|Yes| accepted["Reuse the recorded call"]
  decision -->|No| other["Refuse the retry"]
```

- Only retry the same recorded call while its original allowance remains valid.

[Retry checks](src/README.md) · [Technical guide](README.robot.md)
