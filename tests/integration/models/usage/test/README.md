# Usage, expiry and reconciliation checks

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Model usage and settlement tests](../README.md) › Usage, expiry and reconciliation checks

Late, missing or repeated reports can leave the spending record at odds with the calls made.

## Main files

- [access-clock.test.ts](access-clock.test.ts) — Check authority expiry and queue timing with a
  manually controlled clock
- [actor.test.ts](actor.test.ts) — Exercise expired holds, corrected counts and usage lacking
  an allow decision
- [idle.test.ts](idle.test.ts) — Check idle collection, partial usage lines and retry after
  failed appends
- [post-event.test.ts](post-event.test.ts) — Check group ceilings, fractional costs, late
  receipts and settlement agreement
- [reconcile.test.ts](reconcile.test.ts) — Exercise conflicting reports, manual resolution and
  resumed usage collection

[Verification](../README.robot.md#verification)
