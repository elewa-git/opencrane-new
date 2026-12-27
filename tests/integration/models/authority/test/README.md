# Authority under change

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Model authority checks](../README.md) › Authority under change

These tests address the risk of acting on access that has expired, been revoked or been read
incompletely.

## Main files

- [authority-standalone.test.ts](authority-standalone.test.ts) — Check late revocation, the
  original deadline and group spending after silo removal
- [authority-volume.test.ts](authority-volume.test.ts) — Measure decision time against the
  egress and `ext_authz` bounds amid 100,000 unrelated events
- [authority.test.ts](authority.test.ts) — Separate relevant access changes from unrelated IAM
  activity
- [native-request-authority.test.ts](native-request-authority.test.ts) — Check that decision
  access remains after a native refusal with no IAM receipt
- [budget-scope.test.ts](budget-scope.test.ts) — Refuse budget changes with unknown groups,
  stale access or unsaved payers while preserving exact retries

[Verification](../README.robot.md#verification)
