# Model budget recovery checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Model budget recovery checks

**Restoring budget state after an interrupted model call**

A failure interrupts a budget write or model call → **These tests rebuild state from saved events** → Each hold is recovered, released or kept for later evidence

After an interruption, the caller may not know whether a hold was saved or a request was sent.
A wrong guess could charge someone twice or free money that is still committed.

## Where it fits

A developer runs this suite with Vitest after changing budget replay, leadership or settlement.
The results show where recovered state differs from the saved history.

### Business logic

- Rebuild failed state before making another money decision.
- A hold saved too late does not give its caller late permission.

[Recovery scenarios](test/README.md) · [Technical guide](README.robot.md)
