# Delegated task history checks

[Delegated task history checks](README.md)

## Contract

- Saved events are authoritative, so the delegation projection can be rebuilt from them
- Recorded outcomes stay frozen during a rebuild

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/delegation
nice -n 10 npx vitest run tests/integration/models/delegation/test
```
