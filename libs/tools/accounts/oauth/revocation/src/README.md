# Revocation command and worker modules

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Tools and accounts](../../../../README.md) › [Tool accounts](../../../README.md) › [OAuth Tool Accounts](../../README.md) › [Personal OAuth revocation](../README.md) › Revocation command and worker modules

Start in the account revocation module to see how local disconnection is checked and recorded
before tracing history preparation, token resolution and private cleanup.

## Main files

- [oauth-revoke-material.ts](oauth-revoke-material.ts) — Require original private contents and
  gather exact saved tokens and earlier access copies for revocation
- [oauth-revoke-worker.ts](oauth-revoke-worker.ts) — Contact the provider after a recorded
  local revocation and retire matching predating copies
- [oauth-revoke.ts](oauth-revoke.ts) — Resolve an earlier receipt or exact saved generation
  from account history for revocation
- [revoke-account.ts](revoke-account.ts) — Check membership and the refresh lock to record a
  local revocation without exposing credentials

[Verification](../README.robot.md#verification)
