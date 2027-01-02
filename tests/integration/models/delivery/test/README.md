# Gateway delivery scenarios

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Gateway delivery checks](../README.md) › Gateway delivery scenarios

These tests address the risk of reporting rules as delivered when the gateway is serving
something else.

## Main files

- [gateway-delivery.test.ts](gateway-delivery.test.ts) — Compare receipts, live observations
  and enforced rules, including rejected reloads
- [gateway-reload.test.ts](gateway-reload.test.ts) — Check that a file reload removes the old
  route and the control listener stays on loopback
- [ports.test.ts](ports.test.ts) — Keep test listeners separate and expose port conflicts
  clearly

[Verification](../README.robot.md#verification)
