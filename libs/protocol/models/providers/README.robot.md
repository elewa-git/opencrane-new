# Provider reply contracts

## Fixed verification request

Import `testBody` from `@opencrane/protocol-models-providers/verification`.
Only the selected model varies. Keep the request fields in their original order.
The prompt is `Reply with OK.` with a limit of 16 output tokens, no streaming
or storage and the default service tier. Admission checks the exact serialised
body against this contract before a paid send.

## Settings and receipts

Import [registry checks](src/registry.ts) from
`@opencrane/protocol-models-providers/registry`.
`providerRowSchema` checks the saved revision, position, status, enabled models
and optional check results. `providerListSchema` adds the load time and grant
availability. `providerDetailsSchema` only needs the rows.
`providerRegistrySchema` reads prices and task routing.
`providerChangeReceiptSchema` requires the appended status and checks any
revision, sequence, verification outcome and projection progress supplied.
It uses the [saved status](../../record/receipts/src/progress.ts) but accepts
any text for `content` and `iam` when both are present.

## Usage

Import [usage checks](src/model-usage.ts) from
`@opencrane/protocol-models-providers/model-usage`. A model choice includes
a target, task, state, model name and non-negative assistant count.
[Provider events](../../../events/models/providers/src/choices.ts) define
the services, targets and states used by the browser. The
[JSON check](../../json/README.robot.md) preserves additional JSON fields
on model choices and assistant rows.

## Refusals

Import [refusals](src/refusals.ts) from
`@opencrane/protocol-models-providers/refusals`.
`providerChoiceRefusalSchema` accepts `permission_denied`,
`connection_not_ready` and `model_not_enabled`. A failed provider check
can also return `unknown_price`. Only `providerForbiddenSchema` accepts
that additional reason.
Import the [type](src/refusals.types.ts) `ProviderChoiceRefusal` from
`@opencrane/protocol-models-providers/refusals.types` for a failed choice of model.
