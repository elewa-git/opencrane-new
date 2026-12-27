# Provider availability and retirement

[Provider availability and retirement](README.md)

## Contract

- The final dispatch check must honour a saved retirement even when its projection lags.
- The exact signed command is checked before its shape or reservation, and every refusal must
  withhold the provider key.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/providers
nice -n 10 npx vitest run tests/integration/models/providers/test
```
