# Retry and duplicate cost checks

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Model call retry tests](../README.md) › Retry and duplicate cost checks

Repeated requests can duplicate spending or blur which decision applied to a call.

## Main files

- [call-retry.test.ts](call-retry.test.ts) — Check recovery, concurrent sends and refusal of
  altered or completed retries
- [chat-retry-cost.test.ts](chat-retry-cost.test.ts) — Show that an identical ordinary chat
  replay incurs a second charge
- [retry-diagnostics.ts](retry-diagnostics.ts) — Supply diagnostic support for investigating
  retry checks
- [call-retry-guards.test.ts](call-retry-guards.test.ts) — Refuse altered or stopped call
  retries while preserving unsent calls and their recorded evidence
- [native-retry-identity.test.ts](native-retry-identity.test.ts) — Bind native retries to their
  original identity and access expiry to prevent duplicate calls

[Verification](../README.robot.md#verification)
