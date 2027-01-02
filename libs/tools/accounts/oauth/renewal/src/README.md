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
- [models](models/README.md) — Describes the claim that lets one worker renew an account
- [refresh-request.schema.ts](refresh-request.schema.ts) — Check what a caller supplies to renew or revoke
  an account
- [refresh-conditions.logic.ts](refresh-conditions.logic.ts) — Refuse a renewal when the account or its
  service has changed

[Verification](../README.robot.md#verification)
