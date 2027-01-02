# Company account tests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Company account choices](../README.md) › Company account tests

These tests address the risk of an outdated or mismatched company account being treated as a
valid choice.

## Main files

- [company-opt-in.test.ts](company-opt-in.test.ts) — Check administrator opt-in, removal,
  re-registration and receipt recovery
- [company-profile-reader.test.ts](company-profile-reader.test.ts) — Check saved company
  profiles against expiry, identity and credential custody
- [company-selection.test.ts](company-selection.test.ts) — Check exact company choices,
  concurrent selection and recovery of lost replies
- [connection-stage-lock.test.ts](connection-stage-lock.test.ts) — Check lock timing and
  preservation of the original refusal during connection staging

[Verification](../README.robot.md#verification)
