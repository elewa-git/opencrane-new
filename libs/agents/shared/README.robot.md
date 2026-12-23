# Shared assistant creation

Import `createSharedAssistant` from `@opencrane/agents-shared`.
See [the package guide](README.md) for the administrator’s journey.

## Shared creation

`createSharedAssistant` accepts the caller’s existing deadline. Check access
before one conditional append of `assistant.created`. A retry returns the original
sequence and change ID only for the same actor and choices. Ops handles the
computer claim separately.

## Inputs and tests

Pass the event store, binding, acting member id, request and optional access check.
The request includes a command id, a team assistant id, its name, the owning and
paying group ids and 1 to 32 grants. See the [schema](src/commands.ts) and the
[access and retry tests](../../../apps/server/test/shared-assistant.test.ts).
