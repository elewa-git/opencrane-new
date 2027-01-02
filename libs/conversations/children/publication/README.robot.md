# Side conversation answer publication

[Side conversation answer publication](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-children-publication/origin` | [src/origin.ts](src/origin.ts) |
| `@opencrane/conversations-children-publication/checks` | [src/publication.validators.ts](src/publication.validators.ts) |
| `@opencrane/conversations-children-publication` | [src/publications.ts](src/publications.ts) |
| `@opencrane/conversations-children-publication/refusal` | [src/publication-refusal.logic.ts](src/publication-refusal.logic.ts) |

## Contract

- Callers must verify the signature inside `publish` before trusting decoded `Binding` fields,
  using a signing scope separate from other key uses.
- Both conversation histories load through `load` before the timed participation check, with
  retry loops and subsequent receipt reads bounded separately.
- `childOrigin` rejects mismatched silo or conversation identifiers before reading a parent
  title, and `PublicationConflict` tells the route a review receipt cannot be used.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/children/publication
```
