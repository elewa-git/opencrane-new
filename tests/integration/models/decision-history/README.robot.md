# Model decision history tests

[Model decision history tests](README.md)

## Contract

- Decision reads use captured positions and recent chat events so their cost stays bounded as
  history grows.
- The memory helper measures retained summary caches with a synthetic reader and excludes
  loaded packages from the difference.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/decision-history
nice -n 10 npx vitest run tests/integration/models/decision-history/test
nice -n 10 npm run measure:summaries:memory -w tests/integration/models/decision-history -- computer 3 10000 1
nice -n 10 npm run measure:summaries:memory -w tests/integration/models/decision-history -- chat 2 10000 1
```
