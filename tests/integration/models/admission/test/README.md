# Admission under pressure

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Model admission checks](../README.md) › Admission under pressure

These tests address the risk that a delay or late change sends a refused request or strands
reserved money.

## Main files

- [decision-clock.test.ts](decision-clock.test.ts) — Control the clock to check decision expiry
- [decision-fence.test.ts](decision-fence.test.ts) — Introduce stops, disconnects, timeouts and
  revocations during a decision
- [decision-fields.test.ts](decision-fields.test.ts) — Check which recorded fields affect a
  turn and reject malformed records
- [decision-grants.test.ts](decision-grants.test.ts) — Check grant capacity at 100,000 grantees
  and refuse grants on the wrong model stream

[Verification](../README.robot.md#verification)
