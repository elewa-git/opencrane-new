# Credential custody tests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Credential custody checks](../README.md) › Credential custody tests

Lost replies, competing rotations or a membership change part way through could leave the wrong
credential in use or keep access open for someone who should have lost it.

## Main files

- [bearer-connections.test.ts](bearer-connections.test.ts) — Check bearer credential rotation,
  replay, membership and lost reply recovery
- [connection-custody.test.ts](connection-custody.test.ts) — Check private consent, OAuth
  callbacks and connection recovery when access changes

[Verification](../README.robot.md#verification)
