# Ownership source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [People and access](../../README.md) › [Ownership changes](../README.md) › Ownership source

Start with the ownership state file because it defines which events change the active owner
list.

## Main files

- [commands.ts](commands.ts) — Check access, prepare ownership changes and report their
  progress
- [ownership-confirmation.ts](ownership-confirmation.ts) — Confirm saved appointments for
  members who remain active
- [ownership.ts](ownership.ts) — Rebuild ownership from events and record the initial owner
  list

[Verification](../README.robot.md#verification)
