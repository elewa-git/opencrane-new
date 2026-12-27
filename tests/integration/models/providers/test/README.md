# Provider change tests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Provider availability and retirement](../README.md) › Provider change tests

These tests address the risk of a call using a provider that changed after the original choice.

## Main files

- [provider-model-selection.test.ts](provider-model-selection.test.ts) — Check that removing
  and restoring a model invalidates an earlier selection
- [provider-retirement.test.ts](provider-retirement.test.ts) — Check retirement records, final
  dispatch refusal, released holds and active replies
- [provider-routes.test.ts](provider-routes.test.ts) — Check exact provider commands before
  request details or reservations are considered

[Verification](../README.robot.md#verification)
