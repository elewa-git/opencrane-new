# Memory change identifiers

## Contract

Import `MemoryChangeEventType` from `@opencrane/events-memory-changes`.

| Member | Stored value |
| --- | --- |
| `Written` | `memory.written` |
| `Corrected` | `memory.corrected` |
| `Forgotten` | `memory.forgotten` |
| `CleanupRecorded` | `memory.cleanup_recorded` |

Only corrections and requests to forget trigger `cleanup-memory`.
The receipt names the original change. It cannot trigger more cleanup.
Keep the [examples](../../main/test/memory-cleanup.test.ts) independent
so that changing a name in the writer cannot change the expected wire value.
