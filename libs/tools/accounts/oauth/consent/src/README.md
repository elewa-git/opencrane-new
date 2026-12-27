# Confirmation, exchange worker and actions

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Tools and accounts](../../../../README.md) › [Tool accounts](../../../README.md) › [OAuth Tool Accounts](../../README.md) › [Personal OAuth consent](../README.md) › Confirmation, exchange worker and actions

Begin in the public personal OAuth actions to trace how sign-in requests enter before
inspecting the internal live exchange worker and confirmation flow.

## Main files

- [oauth-confirmation.ts](oauth-confirmation.ts) — Verify saved provider replies, store first
  credentials and conditionally confirm accounts under a profile lock
- [oauth-worker.ts](oauth-worker.ts) — Run single live provider code exchanges with attached
  private evidence and rechecked permissions
- [personal-oauth-actions.ts](personal-oauth-actions.ts) — Start, finish, inspect and cancel
  personal provider sign-in and account selection

[Verification](../README.robot.md#verification)
