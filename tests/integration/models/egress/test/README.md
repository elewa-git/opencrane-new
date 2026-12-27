# Destination checks and closing records

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Outbound connection checks](../README.md) › Destination checks and closing records

Address rebinding or abrupt closure can weaken a connection limit or lose the evidence of its end.

## Main files

- [egress-guard.test.ts](egress-guard.test.ts) — Check ClientHello handling, DNS answers and
  address pinning
- [egress-receipt.test.ts](egress-receipt.test.ts) — Check receipt durability, deduplication,
  forgery refusal and projection rebuilds
- [egress-relay.test.ts](egress-relay.test.ts) — Check relay registration, port use, expiry and
  closing counts

[Verification](../README.robot.md#verification)
