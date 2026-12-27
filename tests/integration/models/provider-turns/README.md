# Provider choice within a turn

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Provider choice within a turn

**Keeping one agent turn tied to its recorded provider, model and price**

A turn records its provider choice and tariff → **These tests compare that record with token claims, dispatch and budget replay** → Developers trace any mismatch before relying on the changed contract

The recorded choice explains which provider handled a turn and how its cost was calculated. If
the token or replay disagrees, a charge may be settled against the wrong terms.

## Where it fits

The test runner starts this suite for developers changing turn tokens, provider binding or
budget replay. Results indicate whether identity and cost records remain aligned.

### Business logic

- A turn token may name only the provider, binding position and model recorded for that turn.
- Redelivery or restart must settle a provider call only once.

[Turn binding tests](test/README.md) · [Technical guide](README.robot.md)
