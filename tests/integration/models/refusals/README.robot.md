# Model refusal checks

[Model refusal checks](README.md)

## Contract

- A removed member stays refused even when saving the deny audit fails.
- A removed model grant is carried through the gateway without a budget reservation or
  dispatch.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/refusals
nice -n 10 npx vitest run tests/integration/models/refusals/test
```
