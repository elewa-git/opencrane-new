# Approval withdrawal source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Withdrawing outdated tool approvals](../README.md) › Approval withdrawal source

Start with the invalidation check, which binds a request to its turn and finds the first later
change that affects it.

## Main files

- [approval-cancellation.ts](approval-cancellation.ts) — Identify access, tool policy and
  takeover changes that cancel an approval
- [approval-invalidation.ts](approval-invalidation.ts) — Check whether an approval still covers
  its turn, member and tool
- [approval-invalidation.types.ts](approval-invalidation.types.ts) — Define the conversation
  history and request details needed for a check

[Verification](../README.robot.md#verification)
