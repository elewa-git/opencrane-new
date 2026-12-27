# Model budget recovery checks

[Model budget recovery checks](README.md)

## Contract

- A duplicate acknowledgement leads to the exact saved payload being applied, while replacement
  writes stop the actor.
- An older loss report must not alter a current hold.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/recovery
nice -n 10 npx vitest run tests/integration/models/recovery/test
```
