# Memory tool catalogue

[Memory tool catalogue](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/events-memory-catalogue` | [src/memory-recall.ts](src/memory-recall.ts) |

## Contract

- `memoryRecallCatalogue` describes the read-only catalogue, while `personalMemoryCatalogue`
  describes the personal tools.
- `isMemoryPolicyInstallation` recognises the built-in policy written during installation.
  Callers remain responsible for access decisions.
- `memoryPolicyLocator` pins the installation to the internal address of the Memory server.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/events/memory/catalogue
```
