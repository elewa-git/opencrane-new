# Model admission checks

[Model admission checks](README.md)

## Contract

- History and access checks share one two-second budget
- An exact turn match is required before the spending check can use the queued message position

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/admission
nice -n 10 npx vitest run tests/integration/models/admission/test
```
