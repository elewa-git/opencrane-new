# Shared assistant replies

Import the list and change checks from `@opencrane/protocol-agents-shared`.
Use `@opencrane/protocol-agents-shared/types` for `SessionAssistant`,
`SharedAssistantRow`, `SharedAssistantGrant` and `SharedAssistantCreateCommand`.
Read grants from a checked administration row. Only the member's session type
excludes them.

## Creation form

`sharedAssistantNameLength` reads the trimmed name bounds of 1 and 200 from
[assistant creation](../../../events/agents/main/src/assistant.ts). The browser checks
the length of the proposed name. The [command](../../../agents/shared/src/commands.ts)
checks the complete name before recording a new assistant.

## Lists and model availability

[The shared assistant contracts](src/shared-assistants.ts) use the saved
[assistant and resource kinds](../../../events/agents/main/src/kinds.ts).
`sharedAssistantListSchema` accepts team assistants with lifecycle state,
computer details and availability. `sharedAssistantModelsSchema` keeps each
model ID and optional retirement flag. Both preserve extra row fields.

The member picker uses `sessionAssistantListSchema` on the same assistant list.
It checks the team, computer status, payer when present and permission to start.
It discards grants and extra fields. [SessionAssistant](src/shared-assistants.types.ts)
comes from the checked fields. The picker reads `ComputerStatus` from
[Computer inventory](../../computers/inventory/src/status.ts). Both lists share
[the status check](../../computers/inventory/src/status-schema.ts).

## Creating an assistant

Earlier replies can contain a tool server ID with a dot. Accept that value
for display. The [creation check](../../../events/agents/main/src/assistant-grant.ts)
still rejects it as an initial grant.

`SharedAssistantCreateCommand` carries the name, owning and paying groups,
grants and original assistant and command IDs. `sharedAssistantReceiptSchema`
requires an appended result. `sharedAssistantChangeSchema` also requires the
[content and permission progress](../../record/receipts/README.robot.md#following-a-change). Both must be current before Web clears the
pending choice. [Public tests](test/shared-assistants.test.ts) cover both replies.
