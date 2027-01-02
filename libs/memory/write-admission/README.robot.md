# Admitting a Memory write

## Callers and limits

Import `acquireMemoryWrite` and `MemoryBusy` from `@opencrane/memory-write-admission/admission`.
Saves, corrections and deletions share this queue in each Server process. Always release the returned
place when the operation ends. The process admits four active writes and
eight waiting writes. Each member can have one active and one waiting write.
The same member cannot reserve the same scope twice. A waiting write has
100 ms. On release, the first eligible waiter takes the free place.

[Server](../../../apps/server/src/memory/commands-routes.ts) recognises
`MemoryBusy` and owns the HTTP reply. The [write commands](../changes/src/README.md)
still take their database locks and conditionally append one event.

## Reading a request

Use [the command reader](src/command-input.ts) for paths and bodies. Server
passes a function that applies the requested Protocol validator. A private
tool supplies a value which the reader checks against the same contract.
Return the validator's output even when it has a different type from its input.

A malformed path raises `MemoryRefused`. Check permission before asking for
the body. A rejected body raises the original Zod validation error so Server
can distinguish these responses without exposing private fields.

Import `readChangeTarget` and `readCommandBody` from
`@opencrane/memory-write-admission/command-input`. Use `MemoryInput` from
`@opencrane/memory-write-admission/command-input.types` for the direct and
deferred inputs.

## Verification

[Input tests](test/command-input.test.ts) verify parser output and refusals.
[Queue tests](test/memory-write-admission.test.ts) check ordering and expiry
with a controlled clock. [Contention tests](../../../apps/server/test/memory/changes/contention.test.ts)
exercise the running service under competing requests.
