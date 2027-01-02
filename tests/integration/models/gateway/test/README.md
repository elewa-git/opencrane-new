# Admission, charging and audit replay

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Model gateway integration checks](../README.md) › Admission, charging and audit replay

Outages, retries and revoked access can separate what a call cost from what the history says
about it.

## Main files

- [audit.ts](audit.ts) — Check audit replay against forged request IDs and an audit outage
- [fixture.types.ts](fixture.types.ts) — Define the shared installation, actor, event log and
  clock for Gateway checks
- [gateway.test.ts](gateway.test.ts) — Exercise admission limits, context-tier charges and tool
  continuations
- [reports.ts](reports.ts) — Provide saved-evidence readers and simulate refused event writes
- [settlement.ts](settlement.ts) — Check single settlement through outages, retries and
  uncertain calls

[Verification](../README.robot.md#verification)
