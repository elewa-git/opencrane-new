# Model provider projection

[Model provider projection](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-models-providers/rebuild` | [src/provider-rebuild.ts](src/provider-rebuild.ts) |
| `@opencrane/projections-models-providers` | [src/providers.ts](src/providers.ts) |

## Contract

- `providers`, `applyProvider` and `replayProviders` track each provider's position on its own
  stream in `ProviderState` for later configuration commands.
- `rebuildProviderProjection` rebuilds beside live tables and commits the table switch together
  with the checkpoint update, and `readProviders` and `retirementBinding` return current
  provider and retirement state.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/models/providers
```
