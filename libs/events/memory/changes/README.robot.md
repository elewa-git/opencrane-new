# Memory change identifiers

## Contract

Import `MemoryChangeEventType` from `@opencrane/events-memory-changes`.

| Member | Stored value |
| --- | --- |
| `Written` | `memory.written` |
| `Corrected` | `memory.corrected` |
| `Forgotten` | `memory.forgotten` |
| `CleanupRecorded` | `memory.cleanup_recorded` |

Use `MemoryCorrectionReason` from the same package for the saved reason.
The accepted values remain `human`, `merge`, `contradiction` and `expiry`.
Keep [wire examples](../../../../tests/events/memory/test/memory-correction.test.ts) independent.

Only corrections and requests to forget trigger `cleanup-memory`.
The receipt names the original change. It cannot trigger more cleanup.
Keep the [examples](../../../../tests/events/memory/test/memory-cleanup.test.ts) independent
so that changing a name in the writer cannot change the expected wire value.
