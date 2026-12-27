# Memory Recall

[Memory Recall](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/events-memory-recall/server` | [src/memory-server-id.ts](src/memory-server-id.ts) |
| `@opencrane/events-memory-recall/receipt` | [src/recall-receipt.ts](src/recall-receipt.ts) |

## Contract

- `recallReceipt` covers owner, thread, generation and expiry.
- `MemoryTool` keeps the tools in the order expected by the private thread.
- The `/server` and `/receipt` entries can be used without loading the Memory catalogue.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/events/memory/recall
```
