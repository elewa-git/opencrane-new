# Single event tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Event Store](../../../README.md) › [Event history reads](../../README.md) › [Single event reads](../README.md) › Single event tests

These tests address the risk of accepting a changed or mismatched creation record as genuine.

## Main files

- [read-event-at.test.ts](read-event-at.test.ts) — Check exact event selection and the caller's
  deadline
- [read-first-event-integrity.test.ts](read-first-event-integrity.test.ts) — Check refusal of
  faulty or changed creation records
- [read-first-event.test.ts](read-first-event.test.ts) — Check creation discovery, position
  sharing and mismatches

[Verification](../README.robot.md#verification)
