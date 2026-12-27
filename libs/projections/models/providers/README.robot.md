# Model provider projection

[Model provider projection](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-models-providers/rebuild` | [src/provider-rebuild.ts](src/provider-rebuild.ts) |
| `@opencrane/projections-models-providers` | [src/providers.ts](src/providers.ts) |
| `@opencrane/projections-models-providers/state` | [src/provider-state.logic.ts](src/provider-state.logic.ts) |
| `@opencrane/projections-models-providers/models/provider-state` | [src/models/provider-state.model.ts](src/models/provider-state.model.ts) |

## Contract

- `applyProvider` works out `ProviderState` from one event without a database. The projection and
  the Models commands both call it, so they cannot disagree about a provider.
- `ProviderState.position` stays on the provider's own stream, because later configuration
  commands compare against it.
- `retirementBinding` gives the model choice that replaces one from a retired provider.
- `providers` and `replayProviders` write the same rows to live and temporary tables.
- `readProviders` leaves the secret reference out of what it returns.
- `rebuildProviderProjection` rebuilds beside the live tables and commits the table switch
  together with the checkpoint update. With `verify`, it stops when the rows differ.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/models/providers
```
