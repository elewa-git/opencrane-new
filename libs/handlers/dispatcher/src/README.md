# Dispatch and upgrades

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Event dispatcher](../README.md) › Dispatch and upgrades

Start with the dispatcher for everyday event flow, then follow the upgrade path when registered
subscriptions change.

## Main files

- [dispatcher.ts](dispatcher.ts) — Queue saved events and track the checkpoint
- [dispatcher.types.ts](dispatcher.types.ts) — Describe checkpoints and upgrade reports
- [models](models/README.md) — Describe what the dispatcher reports to its worker
- [upgrade-scan.ts](upgrade-scan.ts) — Scan history in restartable batches
- [upgrade.ts](upgrade.ts) — Apply subscription changes while workers are stopped

[Verification](../README.robot.md#verification)
