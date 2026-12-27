# Renewal workflow modules

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Tools and accounts](../../../../README.md) › [Tool accounts](../../../README.md) › [OAuth Tool Accounts](../../README.md) › [Personal OAuth renewal](../README.md) › Renewal workflow modules

Begin in the main renewal entry module to trace attempt creation and worker claiming before
following the provider exchange and save steps.

## Main files

- [oauth-refresh-save.ts](oauth-refresh-save.ts) — Check verified worker evidence under the
  profile lock and record the renewed generation once
- [oauth-refresh-worker.ts](oauth-refresh-worker.ts) — Exchange a live claim with the provider
  and verify the private reply against the original account
- [oauth-refresh.ts](oauth-refresh.ts) — Start or join a renewal attempt and issue the single
  live worker claim

[Verification](../README.robot.md#verification)
