# Connection Staging Helpers

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Secrets](../../../README.md) › [Connection Secrets](../../README.md) › [Connection Credential Staging](../README.md) › Connection Staging Helpers

Read the stage lock first to follow the database locking lifecycle, then check material staging
for how verified storage identities are returned.

## Main files

- [connection-stage-lock.ts](connection-stage-lock.ts) — Hold one database lock across staging,
  append recovery and cleanup
- [connection-stage-material.ts](connection-stage-material.ts) — Stage credential material and
  return only a verified storage identity

[Verification](../README.robot.md#verification)
