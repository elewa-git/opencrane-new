# Event writing tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Event Store](../../README.md) › [Event writing](../README.md) › Event writing tests

These tests address the risk of recording a change after access is lost or losing a command's
identity between attempts.

## Main files

- [append-checked-state.test.ts](append-checked-state.test.ts) — Check retry conditions, access
  changes and deadlines
- [model-event.test.ts](model-event.test.ts) — Check Models event fields, identity and payload
  validation
- [server-event.test.ts](server-event.test.ts) — Check default metadata and preserved optional
  fields

[Verification](../README.robot.md#verification)
