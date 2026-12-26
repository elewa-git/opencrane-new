# Provider event contracts

Import the [provider definitions](src/providers.ts) from
`@opencrane/events-models-providers`. The event registry includes all ten
definitions in catalogue order. Only `provider.managed_calls_enabled` belongs
to the budget stream. The other nine use the provider stream.

## Chat task

Import `chatTask` from `@opencrane/events-models-providers/turn-binding` to match
the task on a saved model choice with an ordinary Computer turn. Its wire value
is `chat_turn`. Delegated turns have their own task name and checks.

## Shared choices

Use [the saved choices](src/choices.ts) through
`@opencrane/events-models-providers/choices`. `ProviderEventType` also names
the two records that trigger the first default selection. The service name,
binding target and state schemas expose lower-case keys for Protocol.

## Saved provider choice

Import `providerTurnBindingSchema` and `optionalProviderTurnBindingSchema`
from [`@opencrane/events-models-providers/turn-binding`](src/turn-binding.ts).
Require the provider ID and the positive integer `bindingSequence` together
when signing a choice. The optional check also accepts older turn and budget
records with both fields absent. It rejects a record with only one field.
The [replay tests](../../../../tests/events/budgets/test/provider-turn-validation.test.ts) exercise
the event definitions that use this pair.

## Provider settings

- Provider IDs use [recordIdSchema](../../fields/src/ids.ts) from `@opencrane/events-fields/ids`.
  [providerModelIdSchema](src/ids.ts) also accepts dots in model names. Import it from
  `@opencrane/events-models-providers/ids` to check a name without loading the event definitions.
- `providerKeySchema` accepts the [secret reference](../../connections/main/README.robot.md)
  for a single positive revision. The credential stays in the secret store.
- `providerModelsSchema` accepts up to eleven model IDs. Selecting a model
  grants no access to it.
- `providerBindingSchema` records an active or paused choice for an assistant
  or the silo default. `providerDrainSchema` records the change that stops or
  resumes new admissions while existing calls finish.

## Retirement

`providerRetiredSchema` accepts up to 200 reviewed choices. Each combination of
kind, dependant ID and task must be unique. The old provider must match the
provider being retired. A paused choice must keep its old model. An active
replacement must name another provider and a positive revision.

## Verification

`providerRequestedSchema`, `providerDispatchedSchema` and `providerResultSchema`
share the attempt ID, provider ID, revision, actor and kind of check. The
dispatch and result can name a reservation by UUID. Any reserved or settled
amount must be a safe, non-negative integer in euro cents.
A result can be `pass`, `fail`, `unknown`, `skipped` or `budget_refused`.
The [verification handler](../../../models/main/src/admission/providers/provider-verification.ts)
decides whether a check may actually run.
