# Native model call checks

[Native model call checks](README.md)

## Contract

- Expected events and refusals are written separately from the code under test, so a shared
  mistake is easier to spot.
- The access cases include model revocation that must be refused even while OpenFGA still
  allows the call.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/native-calls
nice -n 10 npx vitest run tests/integration/models/native-calls/test
```
