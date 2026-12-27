# Preparation and delivery

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Gateway tool settings](../../README.md) › [Gateway tool settings](../README.md) › Preparation and delivery

Start with the preparation handler, because it decides which saved publication can become a
gateway update.

## Main files

- [configuration-worker.ts](configuration-worker.ts) — Deliver the latest saved settings under
  the gateway lease
- [gateway-configuration.ts](gateway-configuration.ts) — Prepare settings from a confirmed
  publication
- [report-check.ts](report-check.ts) — Report a failed check with its original cause

[Verification](../README.robot.md#verification)
