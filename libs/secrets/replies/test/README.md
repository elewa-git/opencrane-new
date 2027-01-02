# Reply Reader Tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Secrets](../../README.md) › [Private Reply Reader](../README.md) › Reply Reader Tests

These tests guard against oversized replies bypassing byte checks, unvalidated fields reaching
callers and blurred refusal errors.

## Main files

- [connection-custody-response.test.ts](connection-custody-response.test.ts) — Verify
  byte-limit enforcement, schema field filtering and distinct refusal errors

[Verification](../README.robot.md#verification)
