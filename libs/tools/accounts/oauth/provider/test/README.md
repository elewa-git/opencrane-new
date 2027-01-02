# Provider transport and redirect safeguards

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Tools and accounts](../../../../README.md) › [Tool accounts](../../../README.md) › [OAuth Tool Accounts](../../README.md) › [OAuth Provider Transport and Redirects](../README.md) › Provider transport and redirect safeguards

Local tests confirm that provider calls enforce byte limits, deadlines, cancellation, DNS
pinning and certificate checks while redirect validation blocks unsafe callbacks.

## Main files

- [oauth-exchange.test.ts](oauth-exchange.test.ts) — Verify fixed form delivery, private byte
  retention, byte limits, cancellation, deadlines, DNS pinning and certificate verification
- [oauth-redirect.test.ts](oauth-redirect.test.ts) — Verify exact local loopback callbacks
  succeed while unsafe or ambiguous callback addresses fail

[Verification](../README.robot.md#verification)
