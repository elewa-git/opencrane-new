# Personal tool permission records

## Saved fields

Import [the checks](src/tool-permissions.ts) from `@opencrane/events-tools-permissions`.
The [registry](../../main/src/mcp-events.ts) uses `personalToolChoiceDataSchema`
for `ToolPermissionEventType.ModeSet` (`permission.tool_mode_set`). A record carries `memberId`, `serverId`,
`toolName`, `mode` and a non-negative integer `expectedSequence`.
The command id belongs in the event envelope. Reject extra fields in the data.

Use `personalToolChoiceFieldsSchema` for the tool, mode and sequence shared with
[Protocol](../../../protocol/tools/permissions/README.robot.md). The command
adds a UUID. Only the saved data adds the member and server identities.

## Personal and administrator choices

Use `effectiveToolMode(adminMode, personalMode)` when preparing and checking
a call. Either `block` takes precedence. Otherwise either `ask` requires
confirmation. Missing and null personal choices leave the administrator's
mode unchanged. [Catalogue modes](../catalogue/src/modes.ts) define the three
accepted values and the tool name limit.
