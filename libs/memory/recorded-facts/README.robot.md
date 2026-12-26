# Recorded fact checks

## Revision checks

Use `memoryReferences` from `@opencrane/memory-recorded-facts/memory-lineage`
with stored events for one silo and scope. `checkMemoryReferences` accepts
a lookup for projected metadata. Both return `current(reference, at)`.
Import `MemoryReferenceFact` from `@opencrane/memory-recorded-facts/memory-lineage.types`.
Keep the same revision, expiry, key and dependency checks on both paths.

A missing or expired fact, an invalid supporting revision or a cycle produces
`invalid`. A replaced revision produces `superseded`. A forgotten fact or a
destroyed key produces `erased`. Missing key state throws. Reserve `event-only`
for callers checking recorded history without consulting a key store.

## Turn history

Use `foldMemoryContext` from `@opencrane/memory-recorded-facts/memory-context-fold`.
Import `MemoryContextState` from `@opencrane/memory-recorded-facts/memory-context-fold.types`.
Pass `undefined` for the first step, then the previous state.
Reject any change of silo, participants, turn, thread, Computer or generation.
Keep at most 32 distinct facts across three scopes. Allow one initial load,
then at most four Recall calls with a combined 65,536 bytes. Recorded history
cannot start a process or restore a permit.

## Infrastructure

Read only the events and metadata supplied by the caller. Keep connections,
authorisation and logging with the caller. This package needs no environment
variables or credentials.

## Tests

The [key status test](test/key-status.test.ts) follows one revision across key
creation and deletion. It also verifies that a missing key interrupts delivery.
Follow the [package checks](README.md#how-to-run-or-test-it). The
[reference cases](../../../apps/server/test/memory/recall/recall-references.test.ts)
compare projected and stored history after corrections, expiry and key loss.
The [assistant cases](../../../apps/server/test/memory/mcp/remember/lineage.test.ts)
check that an earlier reference cannot justify a later write after a change.
