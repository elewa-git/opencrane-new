# Relay and receipt source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Isolation](../../../README.md) › [Network checks](../../README.md) › [Outbound connection relay](../README.md) › Relay and receipt source

Start with the relay registry, which controls how long a connection may stay open and when its
outcome is reported.

## Main files

- [models](models/README.md) — Describe the permit and progress of a receipt
- [egress-receipt.ts](egress-receipt.ts) — Save the observation for a closed relay and retry it
- [egress-evidence.infra.ts](egress-evidence.infra.ts) — Keep and verify the local copy until it is saved
- [egress-relay.ts](egress-relay.ts) — Reserve permits, recheck access and close connections
- [egress-relay.types.ts](egress-relay.types.ts) — Define the destination, host listener and
  close record
- [egress-startup.ts](egress-startup.ts) — Recover retained receipts and pair new permits with
  close records

[Verification](../README.robot.md#verification)
