# Assistant event contracts

## Assistant kinds

Use `AssistantKind.Personal` and `AssistantKind.Team` from
[`@opencrane/events-agents/kinds`](src/kinds.ts) when reading an assistant.
The [conversation response check](../../../protocol/conversations/main/src/modes.ts)
uses the same values to show members which kind of assistant they chose.

## Event names

Use `AssistantEventType.Created` and `AssistantEventType.SettingsChanged` from
[`@opencrane/events-agents`](src/assistant.ts) to choose the matching validator.
The first identifies the owner and the second can disable the assistant.

## Creation

Use `assistantCreatedDataSchema` from `@opencrane/events-agents` for
`assistant.created`. Require `assistantId`, `ownerId` and `kind`. Preserve
both lower-case enum keys `personal` and `team` for existing session readers.
A creation record can omit `payingGroupId`, `name` and `grants`. Trim a
supplied name before checking its length of 1 to 200 and reject a NUL.
Reject extra fields.

## Session identity

Import `sessionAssistantSchema` from `@opencrane/events-agents` when a reader
needs the assistant kind, owner and optional paying group. Ignore other fields.
Require a string for each supplied identifier, including empty strings in
earlier records. Never use this partial check to validate a new creation event.
Import [`SessionAssistant`](src/assistant.types.ts) from `@opencrane/events-agents/types`.
[Session examples](../../../../tests/events/people/test/group-mode.test.ts) cover both checks.

## Initial grants

A supplied list contains 1 to 32 entries. Import `assistantGrantSchema`
from `@opencrane/events-agents/grants` to check one grant. The
[resource kinds](src/kinds.ts) identify the two cases. A [model](../../models/providers/src/ids.ts)
identifier accepts 1 to 200 word characters, dots or hyphens. An
`mcp_server` identifier must satisfy the [record ID check](../../fields/src/ids.ts).
Each grant has only `resourceType` and `resourceId`.

## Settings

Use `assistantSettingsChangedDataSchema` from `@opencrane/events-agents` for
`assistant.settings_changed`. Require `assistantId`, `changedBy` and one or
more `changedFields` entries from `model`, `persona`, `tools` and `active`.
The optional `active` field is a boolean. Reject extra fields. Read the
recorded settings independently of the current permission to change them.
