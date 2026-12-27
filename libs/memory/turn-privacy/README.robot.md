# Protecting private facts after delivery

## Reading a saved turn

Use `readRecordedContext` from [Events](../../events/memory/context/README.robot.md#saved-memory-turns).
The revision watcher, the Server bridge and the Stop check use the event
validator for the whole record, including its source and conversation.
Return the validator’s result, including defaults. Malformed JSON or an
invalid event fails the read before a caller can act on it.

## Saving reports

Use `mustRefuseMemoryReport` from `@opencrane/memory-turn-privacy/reports` before
hashing content, saving text or publishing files. A turn without recorded
Memory follows the ordinary checks. With Memory, only a personal session
may save content. Use the saved conversation, assistant kind and message
settings. A report cannot choose its own privacy rules.

[Server](../../../apps/server/src/chat/reports/reports.ts) still validates reports,
publishes files and records lost output without the text. Check [refusals](../../../apps/server/test/memory/reports/memory-report-boundaries.test.ts)
and [replay](../../../apps/server/test/memory/reports/memory-reports.test.ts) together.

## Watching loaded revisions

Import `memoryChanges` from `@opencrane/memory-turn-privacy/watch-revisions`.
The Server bridge keeps one reader per turn. Start at the earliest saved
load position for that person. Check up to 128 later events within ten
seconds. If another page adds evidence, start from the earliest load again.

Pass a correction or deletion id to [the withdrawal check](#withdrawing-loaded-facts).
Advance past that event only after an unchanged result. Check for
expiry even when the poll found no events. The cursor belongs to this
connection. Saved events let the reader start again after a restart.

## Withdrawing loaded facts

Import `invalidateMemoryContext` or `invalidateMemoryAccess` from
`@opencrane/memory-turn-privacy/withdrawal`. Both match the conversation, turn,
thread and input generation to the recorded load. A correction or deletion
needs the saved event id. Omit it for expiry. The access check rejects an
event id. Read the conversation and permission receipts before starting
the short access check. Treat permission lag as unavailable.

Recover an existing receipt before checking for another cause. Append
`agent.memory_context_recorded` once at the checked conversation position.
A conflict or concurrent closure requires a fresh read. Import `confirmedBinding` from
`@opencrane/memory-turn-privacy/stop`. Require the saved event on the original
private conversation and check its requester and assistant.
[Server](../../../apps/server/src/memory/turns/stop.types.ts) owns the eight fields
used to match the active connection. It matches
the live connection to the saved turn and sends Stop. See the [withdrawal tests](../../../apps/server/test/memory/requests/memory-invalidation.test.ts)
and the [access checks](../../../apps/server/test/memory/delivery/access/README.md).

## Tests

Start the [Server test services](../../../apps/server/README.robot.md#test-dependencies).
Use `nice -n 10 npm run typecheck -w @opencrane/memory-turn-privacy` and
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/requests/memory-invalidation.test.ts`.
The [report checks](../../../apps/server/test/memory/reports/README.md) and
[Stop checks](../../../apps/server/test/memory/context/README.md) cover the
effects of a saved withdrawal.
