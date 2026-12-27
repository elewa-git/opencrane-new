# Decision command integration tests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Private model command tests](../README.md) › Decision command integration tests

A misrouted command or concealed settlement failure could leave spending records wrong or
incomplete.

## Main files

- [decision-internal.test.ts](decision-internal.test.ts) — Check private routing, signature
  order, event references and orderly shutdown
- [settlement-handler.test.ts](settlement-handler.test.ts) — Examine settlement forwarding,
  lost computer handling and failure reporting

[Verification](../README.robot.md#verification)
