# Memory cleanup

## Cleanup after a change

Use `@opencrane/memory-cleanup/memory-cleanup` in [Ops](../../../apps/ops/README.robot.md#verified-memory-key-cleanup).
Register `memoryCleanupHandler` with the key directory and a separate content
connection. Match the saved change before deleting keys. Verify the read
position and search fields before appending `memory.cleanup_recorded`
at the checked scope position. An unavailable result records exhausted
retries. It does not prove removal.

Run `recoverMemoryCleanup` from `@opencrane/memory-cleanup/cleanup-recovery` before
starting workers. Scan in groups of 256.
Recreate missing jobs and retry retained failures under their own job ids.
If the completion was saved before the queue failed, finish that job without
deleting keys again. [Restart tests](../../../apps/ops/test/memory/worker-memory-cleanup.test.ts)
use separate jobs and content databases. Offline replay never runs cleanup.

## Infrastructure

Use `MemoryChangeEventType.CleanupRecorded` from
[Memory change events](../../events/memory/changes/README.robot.md)
for the receipt and its stable identifier.
Select jobs and receipts with `HandlerQueue.CleanupMemory` from
`@opencrane/events/handlers`. The cleanup record must identify
`EventSource.Worker` as the source and system principal.

The dispatcher supplies its queue and job database, the Event Store, a
separate connection to the content database and the original key directory.
Use the worker checkpoint to check that the projection reflects the change.
A failed or interrupted job cannot restore hidden text.

## Tests

Follow the [integration checks](src/README.md#how-to-run-or-test-it).
Verify repeated jobs, interruption after the saved completion and the cases
where the projection has yet to process the correction.
