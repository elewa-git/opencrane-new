# Ownership source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [People and access](../../README.md) › [Ownership changes](../README.md) › Ownership source

Start with the ownership state file to see which histories a caller needs. The same role
rules apply to a full membership history and to the shorter summaries used at sign-in.

## Main files

- [commands.ts](commands.ts) — Save an appointment or a step-down
- [ownership-request.schema.ts](ownership-request.schema.ts) — Define the ownership requests that can be made
- [ownership-access.procedure-step.ts](ownership-access.procedure-step.ts) — Confirm who may change or follow ownership
- [ownership-confirmation.ts](ownership-confirmation.ts) — Confirm saved appointments for
  members who remain active
- [ownership.ts](ownership.ts) — Rebuild ownership from events and record the initial owner
  list
- [member-role.logic.ts](member-role.logic.ts) — Combine a member's role with confirmed appointments
- [admission-summary.logic.ts](admission-summary.logic.ts) — Keep the latest admission and group
  ownership changes by member
- [models](models/README.md) — Describe the data these files pass around

[Verification](../README.robot.md#verification)
