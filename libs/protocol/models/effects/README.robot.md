# Call review responses

## Public checks

Use the [recorded choices](../../../events/effects/README.robot.md#choices-used-by-review-forms)
for observations, uncertainty reasons and evidence kinds.
Import the validators directly from `@opencrane/protocol-models-effects`.
Import `EffectDetail` and `EffectStatus` through `@opencrane/protocol-models-effects/types`.
Use `effectListResponseSchema` for `GET /api/org/effects` and
`effectDetailResponseSchema` for `GET /api/org/effects/:permitId`.
Each list item passes `effectStatusSchema`. Only the detail includes the
session token `csrf` and optional `resolutionReceipt`.

Use [the spending states](../spending/README.robot.md#budget-and-charge-choices)
for observations, charge outcomes and evidence kinds. Accept a non-empty
price table name including version punctuation. Amounts are non-negative
safe integers in euro cents. Keep a missing charge distinct from zero.

## Evidence and receipts

Use `@opencrane/events-fields` to check amounts and digests.
A provider receipt includes an amount. A dispatch record must state
`notDispatched: true`. Both require a record reference and a digest of 64
lower-case hexadecimal characters. A resolution can settle or release a call.

Older details can omit `resolutionReceipt`. The current server sends null when
there is no saved decision. A receipt allows only `changeRef`, `eventId`,
`position`, `time`, `resolvedBy`, `outcome` and `settledCents`.
The position must be positive. Never treat a receipt as proof that the
budget has applied the change.

## Conflicts

For a 409 response to `POST /api/org/effects/:permitId/resolve`,
`resolutionConflictSchema` requires a string `status` and returns only that
field. Web keeps the form open on `held` because the evidence is insufficient.
Other statuses trigger another read for the same call.

## Verification

The [contract examples](test/effects.test.ts) check the public fields and
older receipts. The [Server tests](../../../../apps/server/test/budgets/administration/effects.test.ts)
check both endpoints. Run the focused Server cases with Docker and the local
NATS test binary available.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/administration/effects.test.ts \
  -t 'lists 50 unresolved|exposes safe effect evidence'
```
