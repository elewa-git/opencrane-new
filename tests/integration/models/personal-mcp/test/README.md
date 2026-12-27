# Separation between simultaneous callers

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Concurrent personal tool checks](../README.md) › Separation between simultaneous callers

Queues, slow receipts and mid-call revocation create gaps where one person's authority could be
misapplied.

## Main files

- [dispatch-receipts.ts](dispatch-receipts.ts) — Delay receipt replies to create controlled
  timing overlaps
- [mcp-personal-concurrency.test.ts](mcp-personal-concurrency.test.ts) — Race personal calls
  through revocation, queueing and mismatched leases
- [personal-dispatch.ts](personal-dispatch.ts) — Prepare a pair of personal requesters for
  dispatch checks
- [personal-requester.ts](personal-requester.ts) — Build one requester with the local identity
  and account setup a check needs
- [personal-tool-execution.test.ts](personal-tool-execution.test.ts) — Stop blocked personal
  tools from dispatching and require approval for those set to ask

[Verification](../README.robot.md#verification)
