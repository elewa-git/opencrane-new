# Groups source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Groups and participants](../README.md) › Groups source

Start with the group functions, which establish saved membership before a group conversation
begins.

## Main files

- [groups.ts](groups.ts) — Reads saved groups and confirms reviewed membership
- [participants.ts](participants.ts) — Adds, removes or releases a participant after the member
  reviews the list
- [participant-list.procedure.ts](participant-list.procedure.ts) — Shows who is in a conversation and what the viewer
  may do
- [participant-rules.procedure-step.ts](participant-rules.procedure-step.ts) — Decides who may make a change and which changes
  are allowed
- [participant-event.logic.ts](participant-event.logic.ts) — Builds the saved change and recognises it on a
  retry
- [saved-participant-commands.logic.ts](saved-participant-commands.logic.ts) — Finds earlier requests by their
  ID
- [models](models/README.md) — Describes a participant change and the access behind it

[Verification](../README.robot.md#verification)
