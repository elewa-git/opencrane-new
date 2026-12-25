# Shared assistant creation and visibility

Import `createSharedAssistant` from `@opencrane/agents-shared`.
See [the package guide](README.md) for the administrator’s journey.

## Shared creation

`createSharedAssistant` accepts the caller’s existing deadline.
Check the active model list from `@opencrane/models-pricing` before saving a new grant. Check access
before one conditional append of `assistant.created`. A retry returns the original
sequence and change ID only for the same actor and choices. Ops handles the
computer claim separately.

## Lists and receipts

The [HTTP routes](../../../apps/server/src/assistants/routes.ts) check the
active member and their admin permission before calling
[`@opencrane/agents-shared/reads`](src/assistant-reads.ts). For a list or a
single assistant, `visibleAssistant` checks the recorded creation. A member
without admin permission needs `sharedAssistantRead`. Both groups must allow
the member to start a new session. The computer is busy when a turn remains
open since its last claim, loss or retirement.

For an admin checking a creation request, `change` finds the original command
in the assistant stream. The `computers` checkpoint must reach the saved
sequence before content is current. Check permissions with `applied` using
the saved event ID. The two checks can finish at different times.

## Inputs and tests

Pass the event store, binding, acting member id, request and optional access check.
The request includes a command id, a team assistant id, its name, the owning and
paying group ids and 1 to 32 grants. See the [schema](src/commands.ts) and the
[access and retry tests](../../../apps/server/test/conversations/shared/shared-assistant.test.ts).
