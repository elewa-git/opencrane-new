# Queue runtime

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Handler job queue](../README.md) › Queue runtime

Start with the queue runtime because it ties job order, receipts and failure handling together.

## Main files

- [attempt.ts](attempt.ts) — Limit database work to one attempt
- [job-key.ts](job-key.ts) — Keep related conversation events in order
- [queue.ts](queue.ts) — Run saved jobs and record receipts

[Verification](../README.robot.md#verification)
