# Provider reply contracts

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

## Gateway verification

Server imports [verificationReply](src/verification.ts) from
`@opencrane/protocol-models-providers/verification`. HTTP 200 must name
`provider.verification_requested`, the requested provider ID, its reviewed
revision, the saved change ID and a positive sequence. Only HTTP 403 can
carry `unknown_price`. Other refusals can use 400, 402, 409 or 503.
Discard private fields. Fail an unrecognised reply without confirming the change.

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
can also return `unknown_price`. `providerForbiddenSchema` accepts that additional reason.
Import the [type](src/refusals.types.ts) `ProviderChoiceRefusal` from
`@opencrane/protocol-models-providers/refusals.types` for a failed choice of model.
