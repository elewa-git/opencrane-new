# Gateway delivery checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Gateway delivery checks

**Bringing reviewed tool rules into use at the gateway**

Reviewed rules are prepared for the gateway → **These tests compare the intended rules with what the gateway serves** → Matching evidence supports the recorded delivery status

A saved configuration does not prove that the gateway is using it. Mistaking one for the other
could leave a withdrawn route open while its status looks correct.

## Where it fits

A developer runs this suite with Vitest after changing gateway configuration, reloads or
delivery receipts. The results help separate a delivery fault from a listener or test setup
problem.

### Business logic

```mermaid
flowchart TD
  decision{"Does live evidence match exactly?"} -->|Yes| accepted["Record the observation"]
  decision -->|No| other["Withhold acknowledgement"]
```

- Acknowledge delivery only when the live listener matches the expected generation, digests and
  process identity.
- A failed or timed-out read leaves delivery status unknown.

[Gateway delivery scenarios](test/README.md) · [Technical guide](README.robot.md)
