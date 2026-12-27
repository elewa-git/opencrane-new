# Model gateway integration checks

[Model gateway integration checks](README.md)

## Contract

- `UsageFixture` carries the original actor, event log and clock into replay checks.
- `interruptAppends` simulates a refused event write inside the isolated test installation.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/gateway
nice -n 10 npx vitest run tests/integration/models/gateway/test
```
