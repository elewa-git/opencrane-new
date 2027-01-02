# Model dispatch checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Model dispatch checks

**Sending a budgeted model request**

A model call is allowed and budget is held → **These tests recheck the call at the point of sending** → Recorded usage settles the hold

Budget and access can change between approval and sending. A missed change could spend money
after a limit or Stop, while a repeated request could be charged twice.

## Where it fits

A developer runs this suite with Vitest after changing dispatch, holds or root budgets. Its
results show which part of the send sequence needs attention.

### Business logic

```mermaid
flowchart TD
  decision{"Does the final gate permit sending?"} -->|Yes| accepted["Send the request once"]
  decision -->|No| other["Do not send the request"]
```

- An earlier allow decision does not replace the final check before sending.
- Late usage after Stop settles once, at the original tariff and to the original payer.

[Dispatch scenarios](test/README.md) · [Technical guide](README.robot.md)
