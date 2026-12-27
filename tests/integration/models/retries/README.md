# Model call retry tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Model call retry tests

**Recovering a model call after its reply is lost or its sending is interrupted**

A call reserves budget and receives a decision → **These tests repeat, alter or interrupt the call and inspect the saved history** → A developer confirms that recovery still follows the original reservation

A lost reply leaves the caller unsure whether the model was contacted. Treating the retry as
new work could reserve money twice or leave two conflicting decisions for one call.

## Where it fits

A developer changing call recovery or budget admission runs this suite through Vitest. Its
results show whether saved events and replies still agree, which guides review of the change.

### Business logic

```mermaid
flowchart TD
  decision{"Was the matching call already admitted?"} -->|Yes| accepted["Keep it and refuse resend"]
  decision -->|No| other["Reuse the original decision"]
```

- A retry must match the original request before it can recover that call
- An admitted call is never sent again under the same admission

[Retry and duplicate cost checks](test/README.md) · [Technical guide](README.robot.md)
