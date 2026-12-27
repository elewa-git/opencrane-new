# Provider reply contracts

## Settings and receipts

Import actions and readiness states from
[`@opencrane/protocol-models-providers/settings`](src/settings.ts).
Only Server can turn a submitted key into a command with a stored reference.
Web can create a connection or choose models. A key form sends the key to its
own route and never supplies a reference.

A missing change has status `not_found`. A recorded attempt without a result has
outcome `outcome_unknown`. Keep the original command ID when checking again.
Use `providerTestStatus` for a model check that has an outcome other than a
pass or a skipped test. Preserve unfamiliar outcomes for older clients.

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
