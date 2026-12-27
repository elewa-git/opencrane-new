# Computer inventory contract

Read the [package guide](README.md) first.

## Reader and data source

[Server](../../../../apps/server/src/computers/routes.ts) handles
`GET /api/org/computers`. The request needs a session for this organisation
and an active member with owner or admin access. Access refusals use HTTP
401 or 403. An unavailable read uses HTTP 503. Only the successful reply
uses `computersResponseSchema`.

[Projections](../../../projections/computers/src/computers.ts) maps one row per
assistant. Private runtime identifiers, recovery fields and token references
stay in the read model. No inventory field grants access to a live view.

## Wire fields

Import `computerRowSchema` and `computersResponseSchema` directly from
`@opencrane/protocol-computers-inventory`. Both objects reject extra fields.
Import `ComputerRow` and `ComputersResponse` as types from
`@opencrane/protocol-computers-inventory/types`.

- `assistantId` and `ownerId` are non-empty. `kind` is `personal` or `team`.
- `computerId` is null or a non-empty string. `generation` is a non-negative
  safe integer.
- `status` accepts `claiming`, `starting`, `ready`, `suspended`, `lost` and
  `retired`. Chat recovery has its own status.
- `changedAt` belongs to the row. `loadedAt` belongs to the reply, alongside
  `rows`. Both timestamps accept UTC or an explicit offset.

## Shared assistant choices

The [shared assistant list](../../agents/shared/src/shared-assistants.ts) checks `status`
using `computerStatusSchema` from `@opencrane/protocol-computers-inventory/status-schema`.
[Web](../../../../apps/web/state/conversations/shared/session-assistants.ts) imports
`ComputerStatus` from `@opencrane/protocol-computers-inventory/status` without
loading the row checks. A retired computer cannot start a new session.
Other statuses still require `canStartSession`.

## Verification

[Unit examples](test/computers.test.ts) cover both assistant kinds, valid
statuses, malformed identifiers and extra private fields. The
[Server integration tests](../../../../apps/server/test/tools/integrations/administration/integrations.test.ts)
exercise the signed-in and refused routes against the projected rows.
