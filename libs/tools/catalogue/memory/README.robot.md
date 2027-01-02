# Built-in Memory tool setup

[Built-in Memory tool setup](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-catalogue-memory` | [src/memory-policy.ts](src/memory-policy.ts) |

## Contract

- `installMemoryPolicy` saves each installation step against the last known policy version.
- Each installed permission is bound to the exact reviewed tool revision, and the read of the
  original registration is bounded.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/catalogue/memory
```
