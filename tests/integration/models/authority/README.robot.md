# Model authority checks

[Model authority checks](README.md)

## Contract

- Standalone authority keeps its original two-second deadline
- Team grants found after the snapshot are fenced, and a missing projection receipt leads to
  refusal

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/authority
nice -n 10 npx vitest run tests/integration/models/authority/test
```
