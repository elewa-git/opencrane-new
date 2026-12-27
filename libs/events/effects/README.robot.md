# Effect records

## Gateway reports

Import [`gatewayUsageReport`](src/gateway-usage.ts) from
`@opencrane/events-effects/gateway-usage`. The Gateway file reader uses the
same three validators alongside its local refusal and tool records.
Each report needs a permit UUID in `id` and exactly one of these forms.

- Supply `inputTokens` and `outputTokens`. Optional `cachedInputTokens` and
  `cacheWriteTokens` follow the existing [token rules](../models/usage/README.robot.md).
- Use `outcome: "error"` for a provider error.
- Use `uncertainReason: "transport_failure"` or `"missing_usage"` for an uncertain call.

`gatewayUsageReceipt` accepts only a permit UUID in `id`. The sender checks
it against the report before advancing the file offset.
Import `GatewayUsageReport` and `GatewayUsageReceiver` from `@opencrane/events-effects/types`.
`deliverGatewayUsage` sends the validated report to the receiver's `effect`
or `uncertain` callback. It passes the counts or failure unchanged.
Reject extra fields, including model, price table and amount. Keep validation of
the reservation, cache accounting and tariff with the
[Budget writer](../../budgets/actor/src/actor.ts).

## Saved effects

Use `EffectEventType.Observed`, `EffectEventType.Uncertain` and
`EffectEventType.Resolved` to identify the three records.
Import the [validators](src/effects.ts) from `@opencrane/events-effects`
and [EffectObservedData](src/effects.types.ts) from `@opencrane/events-effects/types`.
The [registry](../main/src/registry.ts) associates these records with the effect stream.

- `effect.observed` requires the permit and computer identifiers, tool,
  destination, cost in whole euro cents and either `success` or `error`.
  [Usage](../models/usage/README.robot.md) is optional.
- `effect.uncertain` identifies the permit and computer. The reason must be
  `settle_timeout`, `computer_lost`, `unknown_tariff`, `missing_usage` or
  `transport_failure`. It supplies no final charge.

## Choices used by review forms

Import [the saved choices](src/effect-values.ts) from `@opencrane/events-effects/values`.
`ObservationOutcome` distinguishes a successful attempt from an error. `EffectReason`
describes why a charge is uncertain. `EffectEvidenceKind` distinguishes a provider
receipt from evidence that the request never went out. `EffectResolution` names
the two final outcomes available to the reviewer.

## Resolution

`effect.resolved` requires the permit, reservation, person resolving the
charge, outcome and `settledCents`. A `released` reservation requires zero
cents. The other outcome is `settled`. Include one to ten evidence records.
Each has a reference and digest. A `provider_receipt` includes `amountCents`.
A `dispatch_record` requires `notDispatched` to be true. All objects reject
unrecognised fields. Do not include raw credentials or provider responses.

## Verification

Run the [package checks](README.md#how-to-run-or-test-it) for the catalogue
and the [settlement tests](../../../tests/integration/models/decision-commands/test/settlement-handler.test.ts)
to check replay against the original reservation.
