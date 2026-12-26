# Personal tool choices

Import [the checks](src/tool-permissions.ts) from `@opencrane/protocol-tools-permissions`
and the `PersonalToolChoice` and `PersonalToolPermission` types from
`@opencrane/protocol-tools-permissions/types`.

## Settings and approval cards

[PersonalToolChoice](src/tool-permissions.types.ts) comes from the strict
`personalToolChoiceSchema`. Protocol adds the UUID to the
[shared choice fields](../../../events/tools/permissions/src/tool-permissions.ts).
A command contains only `toolName`, `mode`, `expectedSequence` and
`commandId`. [Server](../../../../apps/server/src/integrations/access/tool-permissions.ts)
and [Tools](../../../tools/catalogue/src/policy/tool-permissions.ts) use that same
schema. The caller must supply a non-negative integer sequence and a UUID.

Tool permission rows accept Allow, Ask, Block or no saved choice. The saved-choice
receipt schema is shared by Settings and chat. Only the requester's pending
approval card includes `personalChoice`, with its server id, latest saved position
and `canAllowAlways`. That flag requires admin Allow and personal Ask. It is a
display hint; the save and dispatch commands check the current rules again.
The [approval API](../../../../docs/api/approvals.md) describes the two separate commands.
