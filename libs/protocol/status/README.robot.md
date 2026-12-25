# Shared status contract

See [Shared status messages](README.md) for the screens that use these statuses.
Import [sharedStateKindSchema](src/shared-state.ts) from `@opencrane/protocol-status`.

Read the checked [SharedStateKind](src/shared-state.types.ts) from
`@opencrane/protocol-status/types`.

## Accepted names

The schema accepts exactly `not_configured`, `draft`, `checking`, `needs_input`,
`ready`, `failed`, `unknown`, `access_changed` and `disabled`. The wire value
`unknown` means a result cannot be confirmed. A missing value fails validation.
A separate flag on the individual reply can allow a retry.

## Browser behaviour

Web combines these names with temporary progress notices in
[PresentationState](../../../apps/web/src/app/core/presentation.types.ts).
These local names do not extend the wire contract.
