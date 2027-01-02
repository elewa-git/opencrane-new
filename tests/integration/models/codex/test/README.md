# Codex compatibility tests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Codex requests and tool calls](../README.md) › Codex compatibility tests

These tests address the risk of Codex messages being misread or accepted under another turn's
identity.

## Main files

- [codex-mcp.test.ts](codex-mcp.test.ts) — Check tool call admission, forwarding, recorded ids
  and mismatched identities
- [codex-native-capture.test.ts](codex-native-capture.test.ts) — Capture native consent and
  check that private output is removed with its run directory
- [gateway-follow-up.test.ts](gateway-follow-up.test.ts) — Check that a recorded tool result is
  accepted in the next model request
- [model-request.test.ts](model-request.test.ts) — Check namespaces, nested parameters and
  output bounds in model requests

[Verification](../README.robot.md#verification)
