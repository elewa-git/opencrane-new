# Integration register contract

Read the [register guide](README.md) for the route and its callers.
Import the [validators](src/integrations.ts) from `@opencrane/protocol-tools-register`.

Import [IntegrationRow and IntegrationsResponse](src/integrations.types.ts) from
`@opencrane/protocol-tools-register/types` for checked rows and lists.

## Successful read

`GET /api/org/integrations` returns `integrationsResponseSchema` on success.
The response contains `rows` and an ISO `loadedAt` timestamp with a time zone.
Each `integrationRowSchema` has a non-empty `serverId`, `name`, `version` and
`accountModel`. The `source` has a `kind` of `catalogue`, `remote_url` or
`package`, plus non-empty `label` and `detail`.

`toolsAllowed` and `toolsTotal` are non-negative integers. Only `toolsTotal`
can be null, meaning the list has not been read. The status carries a
[shared kind](../../status/README.robot.md), non-empty `label` and `detail`,
and an optional boolean `safeToRetry`. These objects reject additional fields.

## Refusal

Use `integrationRefused` and `IntegrationRefusal` in Server replies. Use
`integrationAdminRequired` when the member needs an administrator or owner role.
`integrationsRefusalSchema` requires `status` equal to `refused` and a reason of
`no_session`, `wrong_silo` or `admin_required`. The optional `requiredRole` is
`Owner or Admin`. The [route](../../../../apps/server/src/integrations/routes.ts)
checks current permission before reading the catalogue.

## Availability before an assistant requests a tool

Import `settingsAvailability` and `settingsAvailabilitySchema` from
`@opencrane/protocol-tools-register/availability`.
[Catalogue facts](../../../tools/catalogue/access/src/facts.ts) and
[review receipts](../../../tools/review/src/tool-policy.ts) use the same reply.
The caller supplies the current review check and the saved sequence.
A valid review sets `policy` to `current`. Otherwise it is `unavailable`.
Both cases return `status` as `unavailable` with reason `requester_assistant_required`.
Only a permission check for a member and an assistant can authorise a call.

## Other readers

[Personal connections](../personal/src/personal-connections.ts) reuse only the name
check from the register row. Their account status has its own contract.
